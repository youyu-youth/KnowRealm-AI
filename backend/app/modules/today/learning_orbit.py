from datetime import timedelta

from sqlalchemy import case, func, null, select, union_all
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.modules.capture.schemas import CaptureType
from app.modules.course.models import Course
from app.modules.course_brain.models import Concept
from app.modules.course_brain.schemas import ConceptStatus
from app.modules.learning.mastery import ALGORITHM_VERSION
from app.modules.learning.models import UserConceptMastery
from app.modules.learning_plan.models import LearningGoal, LearningPlan, LearningPlanItem
from app.modules.learning_plan.scheduling import local_today
from app.modules.learning_plan.schemas import PlanItemStatus
from app.modules.quiz.models import Quiz, QuizTest, QuizTestItem
from app.modules.quiz.schemas import QuizAnswerResult
from app.modules.quiz.test_schemas import QuizTestItemResult
from app.modules.record.models import Record
from app.modules.today.schemas import (
    LearningOrbitOut,
    OrbitAccuracyPointOut,
    OrbitCourseMasteryOut,
    OrbitDurationPointOut,
    OrbitDurationSliceOut,
)
from app.modules.today.service import TodayService, local_day_bounds

ORBIT_DAYS = 30


async def get_learning_orbit(session: AsyncSession) -> LearningOrbitOut:
    today = local_today()
    first_day = today - timedelta(days=ORBIT_DAYS - 1)
    start = local_day_bounds(first_day)[0]
    end = local_day_bounds(today)[1]
    week_start = local_day_bounds(today - timedelta(days=today.weekday()))[0]
    days = [first_day + timedelta(days=offset) for offset in range(ORBIT_DAYS)]

    records = (
        select(
            Record.id,
            Record.created_at,
            Record.duration_ms,
            Record.capture_type,
            Record.course_id,
            Course.name.label("course_name"),
        )
        .outerjoin(Course, Record.course_id == Course.id)
        .where(Record.deleted_at.is_(None), Course.deleted_at.is_(None))
        .cte("orbit_records")
    )
    audio = (
        select(records)
        .where(
            records.c.duration_ms > 0,
            records.c.capture_type.in_(
                (CaptureType.RECORDING, CaptureType.AUDIO_IMPORT, CaptureType.MULTI_SOURCE)
            ),
        )
        .cte("orbit_audio")
    )
    total_ms = await session.scalar(select(func.coalesce(func.sum(audio.c.duration_ms), 0)))
    # SQLite 日期函数的毫秒舍入可能把最后一微秒推入下一天。先截到秒再转本地时间。
    audio_day = func.date(func.substr(audio.c.created_at, 1, 19), "localtime")
    duration_by_day = dict(
        (
            await session.execute(
                select(audio_day, func.sum(audio.c.duration_ms))
                .where(audio.c.created_at >= start, audio.c.created_at < end)
                .group_by(audio_day)
            )
        )
        .tuples()
        .all()
    )
    space_duration = func.sum(audio.c.duration_ms)
    distribution_rows = (
        await session.execute(
            select(audio.c.course_id, audio.c.course_name, space_duration)
            .where(audio.c.created_at >= week_start, audio.c.created_at < end)
            .group_by(audio.c.course_id, audio.c.course_name)
            .order_by(space_duration.desc(), audio.c.course_id)
        )
    ).all()
    distribution = [
        OrbitDurationSliceOut(kind="course", course_id=course_id, course_name=name, total_ms=ms)
        for course_id, name, ms in distribution_rows
        if course_id is not None
    ]
    other_ms = sum(slice_.total_ms for slice_ in distribution[5:])
    distribution = distribution[:5]
    if other_ms:
        distribution.append(
            OrbitDurationSliceOut(kind="other", course_id=None, course_name=None, total_ms=other_ms)
        )
    distribution.extend(
        OrbitDurationSliceOut(kind="unassigned", course_id=None, course_name=None, total_ms=ms)
        for course_id, _, ms in distribution_rows
        if course_id is None
    )

    mastery = (
        await session.execute(
            select(Course.id, Course.name, func.avg(UserConceptMastery.mastery_score))
            .join(Concept, Concept.course_id == Course.id)
            .join(UserConceptMastery, UserConceptMastery.concept_id == Concept.id)
            .where(
                Course.deleted_at.is_(None),
                Concept.status == ConceptStatus.CONFIRMED,
                UserConceptMastery.mastery_score.is_not(None),
                UserConceptMastery.algorithm_version == ALGORITHM_VERSION,
            )
            .group_by(Course.id, Course.name)
            .order_by(func.count().desc(), Course.id)
            .limit(6)
        )
    ).all()

    test_source = aliased(Record)
    events = union_all(
        select(
            Quiz.answered_at.label("occurred_at"),
            case((Quiz.answer_result == QuizAnswerResult.CORRECT, 1), else_=0).label("correct"),
        )
        .join(records, records.c.id == Quiz.record_id)
        .where(Quiz.deleted_at.is_(None), Quiz.answer_result.in_(tuple(QuizAnswerResult))),
        select(
            QuizTestItem.answered_at,
            case((QuizTestItem.result == QuizTestItemResult.CORRECT, 1), else_=0),
        )
        .join(QuizTest, QuizTest.id == QuizTestItem.test_id)
        .join(Course, Course.id == QuizTest.course_id)
        .outerjoin(Record, Record.id == QuizTest.record_id)
        .outerjoin(Quiz, Quiz.id == QuizTestItem.quiz_id)
        .outerjoin(test_source, test_source.id == Quiz.record_id)
        .where(
            QuizTestItem.result.in_(tuple(QuizTestItemResult)),
            QuizTestItem.deleted_at.is_(None),
            QuizTest.deleted_at.is_(None),
            Course.deleted_at.is_(None),
            Record.deleted_at.is_(None),
            test_source.deleted_at.is_(None),
        ),
        select(records.c.created_at, null()),
        select(LearningPlanItem.completed_at, null())
        .join(LearningPlan, LearningPlan.id == LearningPlanItem.plan_id)
        .join(LearningGoal, LearningGoal.id == LearningPlan.goal_id)
        .join(Course, Course.id == LearningGoal.course_id)
        .outerjoin(Record, Record.id == LearningPlanItem.record_id)
        .where(
            LearningPlanItem.status == PlanItemStatus.DONE,
            LearningPlan.deleted_at.is_(None),
            Course.deleted_at.is_(None),
            Record.deleted_at.is_(None),
        ),
    ).subquery()
    local_time = func.datetime(func.substr(events.c.occurred_at, 1, 19), "localtime")
    day_key = func.date(local_time)
    hour_key = func.strftime("%H", local_time)
    activity = [0] * 24
    graded_by_day: dict[str, int] = {}
    correct_by_day: dict[str, int] = {}
    for day, hour, count, graded, correct in (
        await session.execute(
            select(
                day_key,
                hour_key,
                func.count(),
                func.count(events.c.correct),
                func.coalesce(func.sum(events.c.correct), 0),
            )
            .where(events.c.occurred_at >= start, events.c.occurred_at < end)
            .group_by(day_key, hour_key)
        )
    ).all():
        activity[int(hour)] += count
        graded_by_day[day] = graded_by_day.get(day, 0) + graded
        correct_by_day[day] = correct_by_day.get(day, 0) + correct

    accuracy: list[OrbitAccuracyPointOut] = []
    for day in days:
        graded = graded_by_day.get(day.isoformat(), 0)
        correct = correct_by_day.get(day.isoformat(), 0)
        accuracy.append(
            OrbitAccuracyPointOut(
                date=day,
                graded_count=graded,
                correct_count=correct,
                accuracy=correct / graded if graded else None,
            )
        )

    return LearningOrbitOut(
        stats=await TodayService.stats(session, total_learning_ms=int(total_ms or 0)),
        trend=[
            OrbitDurationPointOut(date=day, total_ms=duration_by_day.get(day.isoformat(), 0))
            for day in days
        ],
        mastery=[
            OrbitCourseMasteryOut(course_id=course_id, course_name=name, score=score)
            for course_id, name, score in mastery
        ],
        duration_distribution=distribution,
        activity_by_hour=activity,
        practice_accuracy=accuracy,
    )
