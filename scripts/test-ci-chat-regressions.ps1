#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
$workflow = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../.github/workflows/check.yml') -Raw
$scopeMatch = [regex]::Match($workflow, '(?ms)      - name: Detect chat regression scope\r?\n.*?        run: \|\r?\n(?<body>(?:          [^\r\n]*\r?\n)+)')
if (-not $scopeMatch.Success) { throw '未找到工作流回归范围判断。' }
$scopeCode = [scriptblock]::Create(($scopeMatch.Groups['body'].Value -replace '(?m)^          ', ''))
$outputFile = [System.IO.Path]::GetTempFileName()
$originalBase = $env:CHECK_BASE
$originalOutput = $env:GITHUB_OUTPUT

function git {
    param([Parameter(ValueFromRemainingArguments)][string[]]$GitArgs)
    $global:LASTEXITCODE = 0
    if ($GitArgs -contains 'rev-list') { return 'fixture-root' }
    if ($script:gitFailure) { $global:LASTEXITCODE = 7; return }
    if ($GitArgs -notcontains '--no-renames' -or $GitArgs -notcontains '-z') {
        throw '路径检测必须保留删除、重命名两侧及特殊字符。'
    }
    return $script:fixturePaths -join "`0"
}

try {
    $env:GITHUB_OUTPUT = $outputFile
    $cases = @(
        @{ Paths = @(); Chat = $false },
        @{ Paths = @('docs/example.md', '.scratch/chat-workbench/spec.md'); Chat = $false },
        @{ Paths = @('apps/desktop/src/features/chat/ChatMessageList.tsx'); Chat = $true },
        @{ Paths = @('apps/desktop/src/features/workbench/DurablePlanDraft.tsx'); Chat = $true },
        @{ Paths = @('apps/desktop/src/features/documents/DocumentEditor.tsx'); Chat = $true },
        @{ Paths = @('apps/desktop/src/features/documents/DocumentEditor.test.tsx'); Chat = $true },
        @{ Paths = @('apps/desktop/src/pages/documents.$documentId.tsx'); Chat = $true },
        @{ Paths = @('apps/desktop/src/pages/chat-context.$sessionId.tsx'); Chat = $true },
        @{ Paths = @('apps/desktop/src/features/chat/中文 名称.tsx'); Chat = $true },
        @{ Paths = @('backend/app/modules/agent/bound_input.py'); Chat = $true },
        @{ Paths = @('backend/app/modules/agent/graph.py'); Chat = $true },
        @{ Paths = @('backend/app/modules/agent/tools/read_workspace_document.py'); Chat = $true },
        @{ Paths = @('backend/app/modules/learning_plan/drafts.py'); Chat = $true },
        @{ Paths = @('backend/app/modules/workspace_document/service.py'); Chat = $true },
        @{ Paths = @('backend/app/modules/library/service.py'); Chat = $true },
        @{ Paths = @('backend/app/modules/course/service.py'); Chat = $true },
        @{ Paths = @('backend/app/modules/record/service.py'); Chat = $true },
        @{ Paths = @('backend/migrations/0061_plan_draft_task_names.sql'); Chat = $true },
        @{ Paths = @('backend/tests/test_bound_input.py'); Chat = $true },
        @{ Paths = @('backend/tests/test_workspace_documents.py'); Chat = $true },
        @{ Paths = @('backend/tests/test_document_object_references.py'); Chat = $true },
        @{ Paths = @('backend/tests/test_answer_excerpts.py'); Chat = $true },
        @{ Paths = @('backend/tests/test_conversation_compaction.py'); Chat = $true },
        @{ Paths = @('backend/tests/test_agent_time.py'); Chat = $true },
        @{ Paths = @('backend/tests/test_parallel_delegations.py'); Chat = $true },
        @{ Paths = @('backend/tests/test_context_retrieval.py'); Chat = $true },
        @{ Paths = @('backend/tests/sidecar_chat_wait_fixture.py'); Chat = $true },
        @{ Paths = @('packages/api-types/src/schema.d.ts'); Chat = $true },
        @{ Paths = @('pnpm-lock.yaml', 'backend/uv.lock'); Chat = $true },
        @{ Paths = @('.github/workflows/check.yml'); Chat = $true },
        @{ Paths = @('apps/desktop/src/features/chat/old.tsx', 'docs/moved.tsx'); Chat = $true }
    )
    foreach ($case in $cases) {
        $script:fixturePaths = $case.Paths
        foreach ($base in @('fixture-base', '', ('0' * 40))) {
            $env:CHECK_BASE = $base
            Clear-Content -LiteralPath $outputFile
            & $scopeCode
            $expectedBase = if ($base -eq 'fixture-base') { $base } else { 'fixture-root' }
            $expected = "base=$expectedBase`nchat=$($case.Chat.ToString().ToLowerInvariant())"
            if (((Get-Content -LiteralPath $outputFile) -join "`n") -ne $expected) {
                throw "路径选择不符：$($case.Paths -join ', ')；基点：$base"
            }
        }
    }
    $script:gitFailure = $true
    Clear-Content -LiteralPath $outputFile
    $rejected = $false
    try { & $scopeCode } catch { $rejected = $true }
    if (-not $rejected -or (Get-Item -LiteralPath $outputFile).Length -ne 0) {
        throw 'Git 失败必须阻止输出跳过回归的结论。'
    }
    Write-Host "回归范围自检通过：$($cases.Count) 类路径、3 类基点及 Git 失败传播。"
} finally {
    $env:CHECK_BASE = $originalBase
    $env:GITHUB_OUTPUT = $originalOutput
    Remove-Item -LiteralPath $outputFile
}
exit 0
