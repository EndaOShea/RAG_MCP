import type { WorkloadField, WorkloadSpecification } from "../../../schemas/workload.js";

// Foundations that answer without building a chunk or embedding index. Selectors and
// blueprint sections that size chunks, embeddings, or vector stores do not apply to them.
export const indexFreeFoundationIds: readonly string[] = ["full-context-rag", "agentic-search-rag"];

export function indexFreeFoundation(selectedComponentIds: readonly string[]): string | undefined {
  return selectedComponentIds.find((id) => indexFreeFoundationIds.includes(id));
}

export const fullContextPolicy = {
  // Below this size the whole corpus fits a cached prompt with room for the question and answer.
  comfortableCorpusTokens: 200000,
  // Above this size the corpus cannot be loaded as one prompt at all.
  maximumCorpusTokens: 1000000,
  tokensPerPage: 500
} as const;

export type CorpusTokenEstimate = {
  tokens: number;
  basis: string;
};

export function estimateCorpusTokens(specification: WorkloadSpecification): CorpusTokenEstimate | undefined {
  const corpus = specification.corpus;
  const totalTokens = knownValue<number>(corpus?.totalTokens);
  if (totalTokens !== undefined) return { tokens: totalTokens, basis: "corpus.totalTokens" };

  const documentCount = knownValue<number>(corpus?.documentCount);
  const averageTokens = knownValue<number>(corpus?.averageDocumentTokens);
  if (documentCount !== undefined && averageTokens !== undefined) {
    return { tokens: Math.ceil(documentCount * averageTokens), basis: "corpus.documentCount × corpus.averageDocumentTokens" };
  }

  const totalPages = knownValue<number>(corpus?.totalPageCount);
  if (totalPages !== undefined) {
    return { tokens: totalPages * fullContextPolicy.tokensPerPage, basis: `corpus.totalPageCount at ${fullContextPolicy.tokensPerPage} tokens per page` };
  }
  const averagePages = knownValue<number>(corpus?.averagePagesPerDocument);
  if (documentCount !== undefined && averagePages !== undefined) {
    return {
      tokens: Math.ceil(documentCount * averagePages * fullContextPolicy.tokensPerPage),
      basis: `corpus.documentCount × corpus.averagePagesPerDocument at ${fullContextPolicy.tokensPerPage} tokens per page`
    };
  }

  const maximumTokens = knownValue<number>(corpus?.maximumDocumentTokens);
  if (documentCount !== undefined && maximumTokens !== undefined) {
    return { tokens: documentCount * maximumTokens, basis: "corpus.documentCount × corpus.maximumDocumentTokens, an upper bound" };
  }
  return undefined;
}

function knownValue<T>(field: WorkloadField<T> | undefined): T | undefined {
  return field && field.strength !== "unknown" ? field.value : undefined;
}
