"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  CircleSlash,
  Loader2,
  PlayCircle,
  Plus,
  Trash2,
  XCircle,
} from "@/components/ui/icons";
import type {
  HttpMethod,
  ScenarioAssertion,
  ScenarioExtraction,
  ScenarioStep,
  TestScenario,
} from "@/types/studio";
import { useStudioStore } from "@/store/useStudioStore";
import { CodeEditor } from "@/components/common/CodeEditor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { makeId } from "@/lib/utils";
import { UI_TEXT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const labelClass = "text-[9px] font-semibold uppercase tracking-[0.08em] text-muted-foreground";
const inputClass = "h-7 text-[11px]";

function patchStep(scenario: TestScenario, stepId: string, patch: Partial<ScenarioStep>): TestScenario {
  return {
    ...scenario,
    steps: scenario.steps.map((step) => (step.id === stepId ? { ...step, ...patch } : step)),
  };
}

function patchAssertion(
  scenario: TestScenario,
  stepId: string,
  assertionId: string,
  patch: Partial<ScenarioAssertion>,
): TestScenario {
  return {
    ...scenario,
    steps: scenario.steps.map((step) =>
      step.id !== stepId
        ? step
        : {
            ...step,
            assertions: step.assertions.map((assertion) =>
              assertion.id === assertionId ? { ...assertion, ...patch } : assertion,
            ),
          },
    ),
  };
}

function patchExtraction(
  scenario: TestScenario,
  stepId: string,
  extractionId: string,
  patch: Partial<ScenarioExtraction>,
): TestScenario {
  return {
    ...scenario,
    steps: scenario.steps.map((step) =>
      step.id !== stepId
        ? step
        : {
            ...step,
            extractions: step.extractions.map((extraction) =>
              extraction.id === extractionId ? { ...extraction, ...patch } : extraction,
            ),
          },
    ),
  };
}

export function ScenariosPanel() {
  const language = useStudioStore((state) => state.language);
  const t = UI_TEXT[language].scenarios;
  const scenarios = useStudioStore((state) => state.scenarios);
  const variables = useStudioStore((state) => state.variables);
  const upsertScenario = useStudioStore((state) => state.upsertScenario);
  const deleteScenario = useStudioStore((state) => state.deleteScenario);
  const setWorkspaceVariable = useStudioStore((state) => state.setWorkspaceVariable);
  const deleteWorkspaceVariable = useStudioStore((state) => state.deleteWorkspaceVariable);
  const runScenario = useStudioStore((state) => state.runScenario);
  const scenarioRunning = useStudioStore((state) => state.scenarioRunning);
  const lastScenarioRun = useStudioStore((state) => state.lastScenarioRun);

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [varKey, setVarKey] = React.useState("");
  const [varValue, setVarValue] = React.useState("");

  const scenario = scenarios.find((candidate) => candidate.id === selectedId) ?? scenarios[0] ?? null;
  const run = scenario && lastScenarioRun?.scenarioId === scenario.id ? lastScenarioRun : null;

  React.useEffect(() => {
    setConfirmDelete(false);
  }, [scenario?.id]);

  function update(next: TestScenario) {
    upsertScenario(next);
  }

  function createScenario() {
    const created: TestScenario = {
      id: makeId("scn"),
      name: t.newScenario,
      stopOnFailure: true,
      steps: [],
    };
    upsertScenario(created);
    setSelectedId(created.id);
  }

  function addStep() {
    if (!scenario) return;
    const step: ScenarioStep = {
      id: makeId("step"),
      name: `${t.stepName} ${scenario.steps.length + 1}`,
      method: "GET",
      path: "",
      body: "",
      auth: "actor",
      tokenVar: "",
      assertions: [],
      extractions: [],
    };
    update({ ...scenario, steps: [...scenario.steps, step] });
  }

  function moveStep(stepId: string, direction: -1 | 1) {
    if (!scenario) return;
    const index = scenario.steps.findIndex((step) => step.id === stepId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= scenario.steps.length) return;
    const steps = [...scenario.steps];
    const [moved] = steps.splice(index, 1);
    steps.splice(target, 0, moved);
    update({ ...scenario, steps });
  }

  const authOptions = [
    { value: "actor", label: t.authActor },
    { value: "none", label: t.authNone },
    { value: "session", label: t.authSession },
    { value: "variable", label: t.authVariable },
  ] as const;
  const assertionTypeOptions = [
    { value: "status", label: t.assertStatus },
    { value: "field", label: t.assertField },
    { value: "header", label: t.assertHeader },
  ] as const;
  const opOptions = [
    { value: "eq", label: t.opEq },
    { value: "neq", label: t.opNeq },
    { value: "exists", label: t.opExists },
    { value: "contains", label: t.opContains },
    { value: "gt", label: t.opGt },
    { value: "lt", label: t.opLt },
  ] as const;

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      <div className="flex max-h-[38%] shrink-0 flex-col border-b border-border lg:max-h-none lg:w-[232px] lg:border-b-0 lg:border-r xl:w-[264px]">
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-2.5">
          <span className="text-[11px] font-semibold text-foreground">{t.title}</span>
          <Button size="sm" variant="outline" className="ml-auto h-6 gap-1 px-2 text-[10px]" onClick={createScenario}>
            <Plus className="size-3" />
            {t.newScenario}
          </Button>
        </div>
        <div className="flex min-h-0 gap-1 overflow-x-auto p-2 lg:flex-1 lg:flex-col lg:overflow-y-auto">
          {scenarios.length === 0 ? (
            <p className="px-1 py-2 text-[10px] leading-relaxed text-muted-foreground">{t.noScenarios}</p>
          ) : (
            scenarios.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                onClick={() => setSelectedId(candidate.id)}
                className={cn(
                  "focus-ring flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1.5 text-left transition-colors lg:w-full",
                  scenario?.id === candidate.id
                    ? "border-primary/40 bg-primary-soft/60"
                    : "border-transparent hover:bg-accent",
                )}
              >
                <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-foreground">{candidate.name}</span>
                <Badge variant="muted" className="px-1.5 py-0 font-mono text-[8.5px]">
                  {candidate.steps.length}
                </Badge>
              </button>
            ))
          )}
        </div>

        <div className="shrink-0 space-y-1.5 border-t border-border p-2">
          <p className={labelClass}>{t.variables}</p>
          {Object.entries(variables).map(([key, value]) => (
            <div key={key} className="flex items-center gap-1">
              <span className="w-20 shrink-0 truncate font-mono text-[10px] text-foreground">{key}</span>
              <Input
                key={`${key}:${value}`}
                defaultValue={value}
                onBlur={(event) => {
                  if (event.target.value !== value) setWorkspaceVariable(key, event.target.value);
                }}
                placeholder="value"
                className="h-6 min-w-0 flex-1 font-mono text-[10px]"
                aria-label={key}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-5 shrink-0 text-muted-foreground hover:text-danger"
                aria-label={`${t.deleteStep}: ${key}`}
                onClick={() => deleteWorkspaceVariable(key)}
              >
                <Trash2 className="size-3" />
              </Button>
            </div>
          ))}
          <div className="flex items-center gap-1">
            <Input
              value={varKey}
              onChange={(event) => setVarKey(event.target.value)}
              placeholder="key"
              className="h-6 w-20 shrink-0 font-mono text-[10px]"
              aria-label={t.tokenVar}
            />
            <Input
              value={varValue}
              onChange={(event) => setVarValue(event.target.value)}
              placeholder="value"
              className="h-6 min-w-0 flex-1 font-mono text-[10px]"
              aria-label="value"
            />
            <Button
              variant="outline"
              size="icon-sm"
              className="size-6 shrink-0"
              aria-label={t.addVariable}
              disabled={!varKey.trim()}
              onClick={() => {
                setWorkspaceVariable(varKey, varValue);
                setVarKey("");
                setVarValue("");
              }}
            >
              <Plus className="size-3" />
            </Button>
          </div>
        </div>
      </div>

      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-2 lg:p-3">
        {!scenario ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="text-[11px] text-muted-foreground">{t.noScenarios}</p>
            <Button size="sm" variant="outline" className="gap-1.5" onClick={createScenario}>
              <Plus />
              {t.newScenario}
            </Button>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-2">
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2">
              <Input
                value={scenario.name}
                onChange={(event) => update({ ...scenario, name: event.target.value })}
                className="h-7 min-w-[160px] flex-1 text-[12px] font-medium"
                aria-label={t.title}
              />
              <label className="flex cursor-pointer items-center gap-1.5 text-[10px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={scenario.stopOnFailure}
                  onChange={(event) => update({ ...scenario, stopOnFailure: event.target.checked })}
                  className="size-3.5 accent-primary"
                />
                {t.stopOnFailure}
              </label>
              <Button
                size="sm"
                className="h-7 gap-1.5 text-[10px]"
                disabled={scenarioRunning || scenario.steps.length === 0}
                onClick={() => void runScenario(scenario.id)}
              >
                {scenarioRunning ? <Loader2 className="animate-spin" /> : <PlayCircle />}
                {scenarioRunning ? t.running : t.runScenario}
              </Button>
              <Button
                size="sm"
                variant={confirmDelete ? "destructive" : "ghost"}
                className="h-7 gap-1.5 text-[10px]"
                onClick={() => {
                  if (!confirmDelete) {
                    setConfirmDelete(true);
                    return;
                  }
                  deleteScenario(scenario.id);
                  setConfirmDelete(false);
                }}
              >
                <Trash2 />
                {t.deleteScenario}
              </Button>
            </div>

            {run ? (
              <div className="space-y-1.5 rounded-lg border border-border bg-card p-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="success" className="font-mono text-[9px]">
                    {run.passedCount} {t.passed}
                  </Badge>
                  <Badge variant={run.failedCount ? "danger" : "muted"} className="font-mono text-[9px]">
                    {run.failedCount} {t.failed}
                  </Badge>
                  <Badge variant="muted" className="font-mono text-[9px]">
                    {run.skippedCount} {t.skipped}
                  </Badge>
                </div>
                {run.steps.map((result) => (
                  <div key={result.stepId} className="rounded border border-border bg-surface-sunken/50 px-2 py-1.5">
                    <p className="flex items-center gap-1.5 text-[10.5px]">
                      {result.passed === true ? (
                        <CheckCircle2 className="size-3.5 shrink-0 text-success" />
                      ) : result.passed === false ? (
                        <XCircle className="size-3.5 shrink-0 text-danger" />
                      ) : (
                        <CircleSlash className="size-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <span className="min-w-0 flex-1 truncate font-medium text-foreground">{result.name}</span>
                      {result.status !== null ? (
                        <Badge variant="outline" className="px-1.5 py-0 font-mono text-[8.5px]">
                          {result.status}
                        </Badge>
                      ) : null}
                    </p>
                    {result.error ? (
                      <p className="mt-0.5 break-words text-[9.5px] text-danger">{result.error}</p>
                    ) : null}
                    {result.notes?.map((note) => (
                      <p key={note} className="mt-0.5 break-words text-[9.5px] text-warning">
                        {note}
                      </p>
                    ))}
                    {result.assertions.map((assertion) => (
                      <p
                        key={assertion.assertionId}
                        className={cn(
                          "mt-0.5 break-words font-mono text-[9px]",
                          assertion.passed ? "text-success" : "text-danger",
                        )}
                      >
                        {assertion.message}
                      </p>
                    ))}
                  </div>
                ))}
              </div>
            ) : null}

            {scenario.steps.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-[10.5px] text-muted-foreground">
                {t.noSteps}
              </p>
            ) : (
              scenario.steps.map((step, index) => (
                <div key={step.id} className="space-y-2 rounded-lg border border-border bg-card p-2.5">
                  <div className="flex items-center gap-1.5">
                    <Badge variant="muted" className="px-1.5 py-0 font-mono text-[8.5px]">
                      {index + 1}
                    </Badge>
                    <Input
                      value={step.name}
                      onChange={(event) => update(patchStep(scenario, step.id, { name: event.target.value }))}
                      className="h-7 min-w-0 flex-1 text-[11px] font-medium"
                      aria-label={t.stepName}
                    />
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="size-6 text-muted-foreground"
                      aria-label={t.deleteStep}
                      disabled={index === 0}
                      onClick={() => moveStep(step.id, -1)}
                    >
                      <ArrowUp className="size-3" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="size-6 text-muted-foreground"
                      aria-label={t.deleteStep}
                      disabled={index === scenario.steps.length - 1}
                      onClick={() => moveStep(step.id, 1)}
                    >
                      <ArrowDown className="size-3" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="size-6 text-muted-foreground hover:text-danger"
                      aria-label={t.deleteStep}
                      onClick={() => update({ ...scenario, steps: scenario.steps.filter((s) => s.id !== step.id) })}
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Select
                      value={step.method}
                      onValueChange={(value) => update(patchStep(scenario, step.id, { method: value as HttpMethod }))}
                    >
                      <SelectTrigger className="h-7 w-[92px] shrink-0 font-mono text-[10.5px]" aria-label={t.method}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {METHODS.map((method) => (
                          <SelectItem key={method} value={method} className="font-mono text-[10.5px]">
                            {method}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      value={step.path}
                      onChange={(event) => update(patchStep(scenario, step.id, { path: event.target.value }))}
                      placeholder="/courses/{{id}}"
                      className="h-7 min-w-[140px] flex-1 font-mono text-[10.5px]"
                      aria-label={t.path}
                    />
                    <Select
                      value={step.auth}
                      onValueChange={(value) =>
                        update(patchStep(scenario, step.id, { auth: value as ScenarioStep["auth"] }))
                      }
                    >
                      <SelectTrigger className="h-7 w-[128px] shrink-0 text-[10.5px]" aria-label={t.authMode}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {authOptions.map((option) => (
                          <SelectItem key={option.value} value={option.value} className="text-[10.5px]">
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {step.auth === "variable" ? (
                      <Input
                        value={step.tokenVar}
                        onChange={(event) => update(patchStep(scenario, step.id, { tokenVar: event.target.value }))}
                        placeholder={t.tokenVar}
                        className="h-7 w-[110px] shrink-0 font-mono text-[10.5px]"
                        aria-label={t.tokenVar}
                      />
                    ) : null}
                  </div>

                  {step.method !== "GET" && step.method !== "DELETE" ? (
                    <div className="space-y-1">
                      <p className={labelClass}>{t.body}</p>
                      <CodeEditor
                        value={step.body}
                        onChange={(value) => update(patchStep(scenario, step.id, { body: value }))}
                        language="json"
                        height="auto"
                        minHeight="0px"
                        ariaLabel={t.body}
                      />
                    </div>
                  ) : null}

                  <div className="space-y-1">
                    <p className={labelClass}>{t.assertions}</p>
                    {step.assertions.map((assertion) => (
                      <div key={assertion.id} className="flex flex-wrap items-center gap-1">
                        <Select
                          value={assertion.type}
                          onValueChange={(value) =>
                            update(
                              patchAssertion(scenario, step.id, assertion.id, {
                                type: value as ScenarioAssertion["type"],
                              }),
                            )
                          }
                        >
                          <SelectTrigger className="h-6 w-[104px] shrink-0 text-[10px]" aria-label={t.assertions}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {assertionTypeOptions.map((option) => (
                              <SelectItem key={option.value} value={option.value} className="text-[10px]">
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {assertion.type !== "status" ? (
                          <Input
                            value={assertion.path}
                            onChange={(event) =>
                              update(patchAssertion(scenario, step.id, assertion.id, { path: event.target.value }))
                            }
                            placeholder={assertion.type === "header" ? "x-actor-role" : "data.title"}
                            className="h-6 min-w-[110px] flex-1 font-mono text-[10px]"
                            aria-label={t.assertField}
                          />
                        ) : null}
                        <Select
                          value={assertion.op}
                          onValueChange={(value) =>
                            update(
                              patchAssertion(scenario, step.id, assertion.id, {
                                op: value as ScenarioAssertion["op"],
                              }),
                            )
                          }
                        >
                          <SelectTrigger className="h-6 w-[104px] shrink-0 text-[10px]" aria-label="operator">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {opOptions.map((option) => (
                              <SelectItem key={option.value} value={option.value} className="text-[10px]">
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {assertion.op !== "exists" ? (
                          <Input
                            value={assertion.expected}
                            onChange={(event) =>
                              update(
                                patchAssertion(scenario, step.id, assertion.id, { expected: event.target.value }),
                              )
                            }
                            placeholder="expected"
                            className="h-6 w-[110px] shrink-0 font-mono text-[10px]"
                            aria-label="expected"
                          />
                        ) : null}
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="size-5 shrink-0 text-muted-foreground hover:text-danger"
                          aria-label={t.deleteStep}
                          onClick={() =>
                            update(
                              patchStep(scenario, step.id, {
                                assertions: step.assertions.filter((a) => a.id !== assertion.id),
                              }),
                            )
                          }
                        >
                          <Trash2 className="size-3" />
                        </Button>
                      </div>
                    ))}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 gap-1 px-1.5 text-[9.5px] text-muted-foreground"
                      onClick={() =>
                        update(
                          patchStep(scenario, step.id, {
                            assertions: [
                              ...step.assertions,
                              { id: makeId("assert"), type: "status", path: "", op: "eq", expected: "200" },
                            ],
                          }),
                        )
                      }
                    >
                      <Plus className="size-3" />
                      {t.addAssertion}
                    </Button>
                  </div>

                  <div className="space-y-1">
                    <p className={labelClass}>{t.extractions}</p>
                    {step.extractions.map((extraction) => (
                      <div key={extraction.id} className="flex flex-wrap items-center gap-1">
                        <Input
                          value={extraction.varName}
                          onChange={(event) =>
                            update(patchExtraction(scenario, step.id, extraction.id, { varName: event.target.value }))
                          }
                          placeholder="varName"
                          className="h-6 w-[96px] shrink-0 font-mono text-[10px]"
                          aria-label="varName"
                        />
                        <Select
                          value={extraction.source}
                          onValueChange={(value) =>
                            update(
                              patchExtraction(scenario, step.id, extraction.id, {
                                source: value as ScenarioExtraction["source"],
                              }),
                            )
                          }
                        >
                          <SelectTrigger className="h-6 w-[92px] shrink-0 text-[10px]" aria-label={t.source}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="body" className="text-[10px]">
                              body
                            </SelectItem>
                            <SelectItem value="header" className="text-[10px]">
                              {t.assertHeader}
                            </SelectItem>
                          </SelectContent>
                        </Select>
                        <Input
                          value={extraction.path}
                          onChange={(event) =>
                            update(patchExtraction(scenario, step.id, extraction.id, { path: event.target.value }))
                          }
                          placeholder="accessToken"
                          className="h-6 min-w-[110px] flex-1 font-mono text-[10px]"
                          aria-label={t.path}
                        />
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="size-5 shrink-0 text-muted-foreground hover:text-danger"
                          aria-label={t.deleteStep}
                          onClick={() =>
                            update(
                              patchStep(scenario, step.id, {
                                extractions: step.extractions.filter((e) => e.id !== extraction.id),
                              }),
                            )
                          }
                        >
                          <Trash2 className="size-3" />
                        </Button>
                      </div>
                    ))}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 gap-1 px-1.5 text-[9.5px] text-muted-foreground"
                      onClick={() =>
                        update(
                          patchStep(scenario, step.id, {
                            extractions: [
                              ...step.extractions,
                              { id: makeId("extract"), varName: "", source: "body", path: "" },
                            ],
                          }),
                        )
                      }
                    >
                      <Plus className="size-3" />
                      {t.addExtraction}
                    </Button>
                  </div>
                </div>
              ))
            )}

            <Button size="sm" variant="outline" className="h-7 gap-1.5 text-[10px]" onClick={addStep}>
              <Plus />
              {t.addStep}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
