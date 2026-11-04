import { appendFileSync, renameSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

// 文件结束回调包含失败和跳过；未结束文件在补跑清单中整文件重跑。
export default class TestProgressReporter {
  onInit(ctx) {
    this.root = ctx.config.root;
    this.output = process.env.KNOWREALM_TEST_DIAGNOSTICS_DIR;
  }

  onTestRunStart(specifications) {
    writeFileSync(
      join(this.output, "collection.tmp"),
      JSON.stringify({
        complete: true,
        unit: "file",
        items: specifications.map((spec) =>
          relative(this.root, spec.moduleId).replaceAll("\\", "/"),
        ),
      }),
    );
    renameSync(
      join(this.output, "collection.tmp"),
      join(this.output, "collection.json"),
    );
  }

  onTestModuleEnd(module) {
    appendFileSync(
      join(this.output, "completed.jsonl"),
      JSON.stringify(
        relative(this.root, module.moduleId).replaceAll("\\", "/"),
      ) + "\n",
    );
  }
}
