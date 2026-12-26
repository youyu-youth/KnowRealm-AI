import { ProposalPanel } from "./ProposalPanel";
import { ProposalActions } from "./ProposalActions";
import { ProposalReceipt } from "./ProposalReceipt";
import { useState } from "react";
import { Brain } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  libraryApi,
  type AgentProposalOut,
} from "@/features/library/api/library";
import {
  useChatUiStore,
  type ChatTurnMemory,
} from "@/features/chat/chatUiStore";

type ChatMemoryProposalCardProps = {
  sessionId: string;
  /** 当轮展示态（历史恢复入口，规格 §15）；缺省回落到本客户端内存态（done 载荷）。 */
  memory?: ChatTurnMemory | null;
};

type Decision = "APPLIED" | "REJECTED";

/** 消息流内的 MEMORY 提案就地确认卡（工单 06，ADR-0025）：模型经
 * propose_memory 创建的待确认提案，确认写入 / 拒绝零变更；数据源为当轮
 * 展示态（live done 载荷或历史轮次载荷恢复），无提案时不渲染。 */
export function ChatMemoryProposalCard({
  sessionId,
  memory,
}: ChatMemoryProposalCardProps) {
  const { t } = useTranslation();
  const liveMemory = useChatUiStore((state) => state.turnMemory);
  const turnMemory = memory !== undefined ? memory : liveMemory;
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (turnMemory === null || turnMemory.sessionId !== sessionId) {
    return null;
  }
  const proposals = turnMemory.proposals.filter(
    (proposal) => decisions[proposal.proposalId] === undefined,
  );
  const decided = turnMemory.proposals.filter(
    (proposal) => decisions[proposal.proposalId] !== undefined,
  );
  if (turnMemory.proposals.length === 0) {
    return null;
  }

  const decide = (proposalId: string, accept: boolean) => {
    setBusyId(proposalId);
    setError(null);
    const request: Promise<AgentProposalOut> = accept
      ? libraryApi.confirmProposal(proposalId)
      : libraryApi.rejectProposal(proposalId);
    request
      .then((result) => {
        // confirm/reject 端点只会返回终局（APPLIED/REJECTED），FAILED 走错误路径。
        setDecisions((current) => ({
          ...current,
          [proposalId]: result.status === "APPLIED" ? "APPLIED" : "REJECTED",
        }));
      })
      .catch((exc: unknown) =>
        setError(exc instanceof Error ? exc.message : String(exc)),
      )
      .finally(() => setBusyId(null));
  };

  return (
    <ProposalPanel
      title={t("chat.memory.proposalTitle")}
      icon={proposals.length ? Brain : undefined}
    >
      <ul className="divide-border divide-y empty:hidden">
        {proposals.map((proposal) => {
          const items = proposal.items.join(t("chat.memory.usedSeparator"));
          return (
            <li
              key={proposal.proposalId}
              className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0"
            >
              <span className="min-w-0 flex-auto basis-48">{items}</span>
              <ProposalActions
                accept={t("chat.memory.remember")}
                reject={t("chat.operationProposal.decline")}
                acceptLabel={t("chat.memory.accept", { items })}
                rejectLabel={t("chat.memory.reject", { items })}
                busy={busyId !== null}
                onDecide={(accept) => decide(proposal.proposalId, accept)}
              />
            </li>
          );
        })}
      </ul>
      {decided.map((proposal) => (
        <ProposalReceipt
          key={proposal.proposalId}
          applied={decisions[proposal.proposalId] === "APPLIED"}
        >
          <p>
            {decisions[proposal.proposalId] === "APPLIED"
              ? t("chat.memory.proposalAccepted")
              : t("chat.memory.proposalRejected")}
          </p>
        </ProposalReceipt>
      ))}
      {error ? (
        <p role="alert" className="text-destructive text-label">
          {error}
        </p>
      ) : null}
    </ProposalPanel>
  );
}
