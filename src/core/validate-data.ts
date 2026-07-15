import { loadKnowledgeBase } from "./knowledge.js";

const kb = loadKnowledgeBase();
console.error(
  [
    `Validated knowledge base ${kb.version}:`,
    `${kb.ragPatterns.length} RAG patterns`,
    `${kb.chunkingStrategies.length} chunking strategies`,
    `${kb.documentProcessors.length} processors`,
    `${kb.retrievalMethods.length} retrieval methods`,
    `${kb.embeddingOptions.length} embedding options`,
    `${kb.vectorDatabases.length} vector databases`,
    `${kb.evaluationMetrics.length} evaluation metrics`,
    `${kb.scaleBands.length} scale bands`,
    `${kb.modalityGuides.length} modality guides`,
    `${kb.vocabularies.length} vocabularies`,
    `${kb.architectureComponents.length} architecture components`,
    `${kb.architecturePatternClassifications.length} pattern classifications`,
    `${kb.taskIntentProfiles.length} task-intent profiles`
  ].join(" ")
);
