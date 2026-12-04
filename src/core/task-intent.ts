import type { TaskIntent, TaskIntentInference } from "../../schemas/capabilities.js";
import type { KnowledgeBase, TaskIntentProfile } from "../../schemas/knowledge.js";
import type { WorkloadField, WorkloadSpecification } from "../../schemas/workload.js";

// Every query type in the queryTypes vocabulary is listed. A null entry is deliberate: that query type
// describes the shape of the question, not what makes a result useful, and is handled elsewhere
// (structured retrieval capabilities, time and freshness controls, or modality selection).
export const queryTypeIntent: Record<string, TaskIntent | null> = {
  "fact-lookup": "fact-lookup",
  "exact-lookup": "exact-identifier-lookup",
  "code-search": "exact-identifier-lookup",
  synthesis: "cross-document-synthesis",
  "multi-hop": "multi-hop-relationship",
  conversational: "conversational-followup",
  troubleshooting: "fact-lookup",
  aggregation: null,
  "structured-lookup": null,
  temporal: null,
  "visual-question-answering": null
};

export function inferTaskIntent(specification: WorkloadSpecification, kb: KnowledgeBase): TaskIntentInference {
  const description = knownValue(specification.task?.description);
  const examples = knownValue(specification.task?.examples) ?? [];
  const statements = [description, ...examples].filter((value): value is string => Boolean(value));
  const scored = kb.taskIntentProfiles.map((profile) => scoreProfile(profile, statements));
  const queryTypes = knownValue(specification.corpus?.queryTypes) ?? [];
  for (const queryType of queryTypes) {
    const intent = queryTypeIntent[queryType];
    if (!intent) continue;
    const match = scored.find(({ profile }) => profile.id === intent);
    if (match) {
      match.score += 60;
      match.evidence.push(`The normalized query type is ${queryType}.`);
    }
  }
  const ranked = scored
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score || left.profile.id.localeCompare(right.profile.id));
  const first = ranked[0];
  const second = ranked[1];
  const hasPlainLanguage = statements.length > 0;

  if (!first) {
    if (hasPlainLanguage) return clarificationInference([]);
    return {
      schemaVersion: "1.0",
      status: "unresolved",
      candidateIntents: [],
      confidence: "low",
      evidence: ["No ordinary-language task description, examples, or recognized intent-bearing query type were supplied."]
    };
  }

  const closeHighImpactAlternative = second &&
    (first.profile.highImpact || second.profile.highImpact) &&
    first.score - second.score < 20;
  if (hasPlainLanguage && closeHighImpactAlternative) {
    return clarificationInference(ranked.slice(0, 3).map(({ profile }) => profile.id), [
      ...first.evidence,
      ...second.evidence
    ]);
  }

  return {
    schemaVersion: "1.0",
    status: "inferred",
    primaryIntent: first.profile.id,
    candidateIntents: ranked.map(({ profile }) => profile.id),
    confidence: first.score >= 80 ? "high" : "medium",
    evidence: unique(first.evidence)
  };
}

// A profile scores its strongest matching signal, not the sum of every match. Summing let several
// generic fact-lookup phrasings ("in our policy documents", "What is ...?") outscore one specific
// signal such as "counterargument" or "part number", which says far more about the task.
function scoreProfile(profile: TaskIntentProfile, statements: string[]) {
  let score = 0;
  const evidence: string[] = [];
  for (const statement of statements) {
    for (const signal of profile.plainLanguageSignals) {
      const expression = new RegExp(signal.pattern, "i");
      if (!expression.test(statement)) continue;
      score = Math.max(score, signal.weight);
      evidence.push(statement);
    }
  }
  return { profile, score, evidence: unique(evidence) };
}

function clarificationInference(candidateIntents: TaskIntent[], evidence: string[] = []): TaskIntentInference {
  return {
    schemaVersion: "1.0",
    status: "clarification-required",
    candidateIntents,
    confidence: "low",
    evidence: unique(evidence.length > 0 ? evidence : ["The task wording does not identify what relationship makes a result useful."]),
    clarification: {
      question: "Should a useful result answer, support, contradict, oppose, match exactly, or simply discuss the query?",
      reason: "That distinction changes retrieval, reranking, and evaluation requirements.",
      plainLanguageOptions: ["answer it", "support it", "contradict it", "oppose it", "match exact terms", "simply discuss it"]
    }
  };
}

function knownValue<T>(field: WorkloadField<T> | undefined): T | undefined {
  return field && field.strength !== "unknown" ? field.value : undefined;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}
