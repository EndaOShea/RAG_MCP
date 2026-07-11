import type { KnowledgeBase, Vocabulary, VocabularyName } from "../../schemas/knowledge.js";

export type VocabularyDiagnostic = {
  vocabulary: VocabularyName;
  originalValue: string;
  status: "canonical" | "alias" | "unknown";
  canonicalValue?: string;
  suggestion?: string;
};

export type VocabularyNormalizationResult = {
  values: string[];
  diagnostics: VocabularyDiagnostic[];
};

export function getVocabulary(kb: KnowledgeBase, name: VocabularyName): Vocabulary {
  const vocabulary = kb.vocabularies.find((candidate) => candidate.id === name);
  if (!vocabulary) {
    throw new Error(`Missing required vocabulary: ${name}`);
  }
  return vocabulary;
}

export function normalizeVocabularyValues(
  kb: KnowledgeBase,
  name: VocabularyName,
  originalValues: string[]
): VocabularyNormalizationResult {
  const vocabulary = getVocabulary(kb, name);
  const canonicalByToken = new Map<string, { id: string; isAlias: boolean }>();

  for (const entry of vocabulary.values) {
    canonicalByToken.set(normalizeToken(entry.id), { id: entry.id, isAlias: false });
    for (const alias of entry.aliases) {
      canonicalByToken.set(normalizeToken(alias), { id: entry.id, isAlias: true });
    }
  }

  const values: string[] = [];
  const diagnostics = originalValues.map((originalValue): VocabularyDiagnostic => {
    const token = normalizeToken(originalValue);
    const match = canonicalByToken.get(token);
    if (match) {
      if (!values.includes(match.id)) values.push(match.id);
      return {
        vocabulary: name,
        originalValue,
        status: match.isAlias ? "alias" : "canonical",
        canonicalValue: match.id
      };
    }

    const suggestion = suggestCanonicalValue(token, vocabulary);
    return {
      vocabulary: name,
      originalValue,
      status: "unknown",
      ...(suggestion ? { suggestion } : {})
    };
  });

  return { values, diagnostics };
}

function suggestCanonicalValue(token: string, vocabulary: Vocabulary): string | undefined {
  if (!token) return undefined;
  const candidates = vocabulary.values
    .map((entry) => ({ id: entry.id, distance: levenshteinDistance(token, normalizeToken(entry.id)) }))
    .sort((left, right) => left.distance - right.distance || left.id.localeCompare(right.id));
  const [best, second] = candidates;
  if (!best) return undefined;

  const threshold = Math.max(1, Math.min(3, Math.floor(Math.max(token.length, best.id.length) * 0.25)));
  if (best.distance > threshold) return undefined;
  if (second && second.distance === best.distance) return undefined;
  return best.id;
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase();
}

function levenshteinDistance(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitution = previous[rightIndex - 1] + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1);
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        substitution
      );
    }
    previous.splice(0, previous.length, ...current);
  }
  return previous[right.length];
}
