import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ChunkingStrategySchema,
  DecisionRuleSchema,
  DocumentProcessorSchema,
  EmbeddingOptionSchema,
  EvaluationMetricSchema,
  KnowledgeBaseSchema,
  KnowledgeManifestSchema,
  ModalityGuideSchema,
  ProblemGuideSchema,
  RagPatternSchema,
  RetrievalMethodSchema,
  ScaleBandSchema,
  TaskIntentProfileSchema,
  VectorDatabaseSchema,
  VocabularySchema,
  type KnowledgeBase,
  type KnowledgeManifest
} from "../../schemas/knowledge.js";
import {
  ArchitectureComponentSchema,
  ArchitecturePatternClassificationSchema
} from "../../schemas/architecture.js";
import { assertScaleBandsReachable } from "./scale.js";
import { assertKnowledgeIntegrity } from "./integrity.js";

let cached: KnowledgeBase | undefined;

function dataPath(): string {
  if (process.env.RAG_MCP_DATA_PATH) {
    return process.env.RAG_MCP_DATA_PATH;
  }

  const cwdPath = join(process.cwd(), "data/knowledge.json");
  if (existsSync(cwdPath)) {
    return cwdPath;
  }

  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, "../../data/knowledge.json");
}

export function loadKnowledgeBase(): KnowledgeBase {
  if (cached) {
    return cached;
  }

  const manifestPath = dataPath();
  const raw = readFileSync(manifestPath, "utf8");
  const parsed = JSON.parse(raw) as unknown;
  cached = parseKnowledgeData(parsed, manifestPath);
  assertUniqueIds(cached);
  assertKnowledgeReferences(cached);
  assertKnowledgeIntegrity(cached);
  return cached;
}

export function loadKnowledgeBaseFromPath(path: string): KnowledgeBase {
  const raw = readFileSync(path, "utf8");
  const parsed = JSON.parse(raw) as unknown;
  const kb = parseKnowledgeData(parsed, path);
  assertUniqueIds(kb);
  assertKnowledgeReferences(kb);
  assertKnowledgeIntegrity(kb);
  return kb;
}

function parseKnowledgeData(parsed: unknown, manifestPath: string): KnowledgeBase {
  const maybeManifest = KnowledgeManifestSchema.safeParse(parsed);
  if (!maybeManifest.success) {
    return KnowledgeBaseSchema.parse(parsed);
  }

  return loadSectionedKnowledgeBase(maybeManifest.data, dirname(manifestPath));
}

function loadSectionedKnowledgeBase(manifest: KnowledgeManifest, baseDir: string): KnowledgeBase {
  const sectionPath = (relativePath: string) => join(baseDir, relativePath);
  const readSectionFile = (relativePath: string): unknown[] => {
    const parsed = JSON.parse(readFileSync(sectionPath(relativePath), "utf8")) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error(`Knowledge section file must contain an array: ${relativePath}`);
    }
    return parsed;
  };
  const readSection = (sectionFiles: string | string[]): unknown[] => {
    const files = Array.isArray(sectionFiles) ? sectionFiles : [sectionFiles];
    return files.flatMap((relativePath) => readSectionFile(relativePath));
  };

  return KnowledgeBaseSchema.parse({
    version: manifest.version,
    lastReviewed: manifest.lastReviewed,
    ragPatterns: RagPatternSchema.array().parse(readSection(manifest.sections.ragPatterns)),
    chunkingStrategies: ChunkingStrategySchema.array().parse(readSection(manifest.sections.chunkingStrategies)),
    documentProcessors: DocumentProcessorSchema.array().parse(readSection(manifest.sections.documentProcessors)),
    problemGuides: ProblemGuideSchema.array().parse(readSection(manifest.sections.problemGuides)),
    retrievalMethods: RetrievalMethodSchema.array().parse(readSection(manifest.sections.retrievalMethods)),
    embeddingOptions: EmbeddingOptionSchema.array().parse(readSection(manifest.sections.embeddingOptions)),
    vectorDatabases: VectorDatabaseSchema.array().parse(readSection(manifest.sections.vectorDatabases)),
    evaluationMetrics: EvaluationMetricSchema.array().parse(readSection(manifest.sections.evaluationMetrics)),
    scaleBands: ScaleBandSchema.array().parse(readSection(manifest.sections.scaleBands)),
    modalityGuides: ModalityGuideSchema.array().parse(readSection(manifest.sections.modalityGuides)),
    vocabularies: VocabularySchema.array().parse(readSection(manifest.sections.vocabularies)),
    architectureComponents: ArchitectureComponentSchema.array().parse(readSection(manifest.sections.architectureComponents)),
    architecturePatternClassifications: ArchitecturePatternClassificationSchema.array().parse(
      readSection(manifest.sections.architecturePatternClassifications)
    ),
    taskIntentProfiles: manifest.sections.taskIntentProfiles
      ? TaskIntentProfileSchema.array().parse(readSection(manifest.sections.taskIntentProfiles))
      : [],
    decisionRules: DecisionRuleSchema.array().parse(readSection(manifest.sections.decisionRules))
  });
}

function assertUniqueIds(kb: KnowledgeBase): void {
  const ids = [
    ...kb.ragPatterns.map((item) => item.id),
    ...kb.chunkingStrategies.map((item) => item.id),
    ...kb.problemGuides.map((item) => item.id),
    ...kb.documentProcessors.map((item) => `processor:${item.format}`),
    ...kb.retrievalMethods.map((item) => item.id),
    ...kb.embeddingOptions.map((item) => item.id),
    ...kb.vectorDatabases.map((item) => item.id),
    ...kb.evaluationMetrics.map((item) => item.id),
    ...kb.scaleBands.map((item) => item.id),
    ...kb.modalityGuides.map((item) => item.id),
    ...kb.vocabularies.map((item) => `vocabulary:${item.id}`),
    ...kb.architectureComponents.map((item) => `component:${item.id}`),
    ...kb.taskIntentProfiles.map((item) => `intent:${item.id}`),
    ...kb.decisionRules.map((item) => `rule:${item.id}`)
  ];
  const seen = new Set<string>();
  const duplicates = ids.filter((id) => {
    if (seen.has(id)) return true;
    seen.add(id);
    return false;
  });

  if (duplicates.length > 0) {
    throw new Error(`Duplicate knowledge IDs: ${duplicates.join(", ")}`);
  }
}

export function assertKnowledgeReferences(kb: KnowledgeBase): void {
  const chunkingIds = new Set(kb.chunkingStrategies.map((item) => item.id));
  const retrievalIds = new Set(kb.retrievalMethods.map((item) => item.id));
  const ragPatternIds = new Set(kb.ragPatterns.map((item) => item.id));
  const architectureComponentIds = new Set(kb.architectureComponents.map((item) => item.id));
  const failures: string[] = [];
  const capabilityComponents = new Set([
    "document-processor", "ocr", "record-store", "query-processor", "embedding", "chunker",
    "sparse-retriever", "dense-retriever", "vector-search-store", "fusion", "reranker",
    "context-packer", "generator", "judge", "operations"
  ]);
  const vocabularyById = new Map(kb.vocabularies.map((vocabulary) => [vocabulary.id, vocabulary]));
  const vocabularyValues = (id: "fileTypes" | "modalities" | "contentTraits" | "deploymentTargets") =>
    new Set(vocabularyById.get(id)?.values.map((entry) => entry.id) ?? []);
  const fileTypes = vocabularyValues("fileTypes");
  const modalities = vocabularyValues("modalities");
  const contentTraits = vocabularyValues("contentTraits");
  const deploymentTargets = vocabularyValues("deploymentTargets");

  kb.documentProcessors.forEach((processor, processorIndex) => {
    if (!fileTypes.has(processor.format)) {
      failures.push(`documentProcessors[${processorIndex}].format references unknown fileTypes value "${processor.format}"`);
    }
  });

  kb.retrievalMethods.forEach((method, methodIndex) => {
    method.traitTags.forEach((trait, traitIndex) => {
      if (!contentTraits.has(trait)) {
        failures.push(`retrievalMethods[${methodIndex}].traitTags[${traitIndex}] references unknown contentTraits value "${trait}"`);
      }
    });
  });

  kb.embeddingOptions.forEach((option, optionIndex) => {
    option.modality.forEach((modality, modalityIndex) => {
      if (!modalities.has(modality)) {
        failures.push(`embeddingOptions[${optionIndex}].modality[${modalityIndex}] references unknown modalities value "${modality}"`);
      }
    });
  });

  kb.vectorDatabases.forEach((database, databaseIndex) => {
    database.deployment.forEach((deployment, deploymentIndex) => {
      if (!deploymentTargets.has(deployment)) {
        failures.push(`vectorDatabases[${databaseIndex}].deployment[${deploymentIndex}] references unknown deploymentTargets value "${deployment}"`);
      }
    });
  });

  kb.ragPatterns.forEach((pattern, patternIndex) => {
    pattern.recommendedChunking.forEach((id) => {
      if (!chunkingIds.has(id)) {
        failures.push(
          `ragPatterns[${patternIndex}].recommendedChunking references missing chunking strategy "${id}"`
        );
      }
    });

    pattern.retrievalFit.forEach((id) => {
      if (!retrievalIds.has(id)) {
        failures.push(`ragPatterns[${patternIndex}].retrievalFit references missing retrieval method "${id}"`);
      }
    });
  });

  kb.scaleBands.forEach((band, bandIndex) => {
    band.recommendedArchitecture.forEach((id, architectureIndex) => {
      if (!ragPatternIds.has(id)) {
        failures.push(`scaleBands[${bandIndex}].recommendedArchitecture[${architectureIndex}] references missing RAG pattern "${id}"`);
      }
    });
  });

  kb.architectureComponents.forEach((component, componentIndex) => {
    component.sourcePatternIds.forEach((id, sourceIndex) => {
      if (!ragPatternIds.has(id)) {
        failures.push(`architectureComponents[${componentIndex}].sourcePatternIds[${sourceIndex}] references missing RAG pattern "${id}"`);
      }
    });
    for (const [relationship, ids] of Object.entries(component.relationships)) {
      ids.forEach((id, relationshipIndex) => {
        if (!architectureComponentIds.has(id)) {
          failures.push(`architectureComponents[${componentIndex}].relationships.${relationship}[${relationshipIndex}] references missing component "${id}"`);
        }
      });
    }
    component.chunking.forEach((id, chunkingIndex) => {
      if (!chunkingIds.has(id)) {
        failures.push(`architectureComponents[${componentIndex}].chunking[${chunkingIndex}] references missing chunking strategy "${id}"`);
      }
    });
    component.retrieval.forEach((id, retrievalIndex) => {
      if (!retrievalIds.has(id)) {
        failures.push(`architectureComponents[${componentIndex}].retrieval[${retrievalIndex}] references missing retrieval method "${id}"`);
      }
    });
  });

  const classifiedPatternIds = new Set<string>();
  kb.architecturePatternClassifications.forEach((classification, classificationIndex) => {
    if (!ragPatternIds.has(classification.patternId)) {
      failures.push(`architecturePatternClassifications[${classificationIndex}].patternId references missing RAG pattern "${classification.patternId}"`);
    }
    if (!architectureComponentIds.has(classification.componentId)) {
      failures.push(`architecturePatternClassifications[${classificationIndex}].componentId references missing component "${classification.componentId}"`);
    }
    if (classifiedPatternIds.has(classification.patternId)) {
      failures.push(`architecturePatternClassifications contains duplicate pattern "${classification.patternId}"`);
    }
    classifiedPatternIds.add(classification.patternId);
  });
  for (const patternId of ragPatternIds) {
    if (!classifiedPatternIds.has(patternId)) {
      failures.push(`architecturePatternClassifications does not classify RAG pattern "${patternId}"`);
    }
  }

  kb.decisionRules.forEach((rule, ruleIndex) => {
    rule.recommend.forEach((id) => {
      if (!ragPatternIds.has(id)) {
        failures.push(`decisionRules[${ruleIndex}].recommend references missing RAG pattern "${id}"`);
      }
    });

    rule.avoid.forEach((id) => {
      if (!ragPatternIds.has(id)) {
        failures.push(`decisionRules[${ruleIndex}].avoid references missing RAG pattern "${id}"`);
      }
    });

    for (const [groupName, conditions] of Object.entries(rule.when)) {
      conditions.forEach((condition, conditionIndex) => {
        if (condition.field === "documentCount") return;
        const vocabularyName = condition.field;
        const vocabulary = vocabularyById.get(vocabularyName);
        if (!vocabulary) {
          failures.push(`decisionRules[${ruleIndex}].when.${groupName}[${conditionIndex}] requires missing vocabulary "${vocabularyName}"`);
          return;
        }
        if (!vocabulary.values.some((entry) => entry.id === condition.value)) {
          failures.push(
            `decisionRules[${ruleIndex}].when.${groupName}[${conditionIndex}] references unknown ${vocabularyName} value "${condition.value}"`
          );
        }
      });
    }
  });

  kb.taskIntentProfiles.forEach((profile, profileIndex) => {
    for (const [field, mapping] of Object.entries({
      requiredCapabilities: profile.requiredCapabilities,
      preferredCapabilities: profile.preferredCapabilities,
      unsuitableFamilies: profile.unsuitableFamilies
    })) {
      for (const component of Object.keys(mapping)) {
        if (!capabilityComponents.has(component)) {
          failures.push(`taskIntentProfiles[${profileIndex}].${field} references unknown component "${component}"`);
        }
      }
    }
  });

  const requiredVocabularies = [
    "fileTypes",
    "modalities",
    "contentTraits",
    "queryTypes",
    "constraints",
    "deploymentTargets"
  ] as const;
  for (const requiredVocabulary of requiredVocabularies) {
    if (!vocabularyById.has(requiredVocabulary)) {
      failures.push(`vocabularies is missing required group "${requiredVocabulary}"`);
    }
  }

  const requiredTaskIntents = [
    "fact-lookup", "semantic-similarity", "counterargument-retrieval", "claim-verification",
    "exact-identifier-lookup", "multi-hop-relationship", "conversational-followup"
  ];
  const taskIntentIds = new Set<string>(kb.taskIntentProfiles.map(({ id }) => id));
  if (kb.version.includes("capabilities")) {
    for (const requiredIntent of requiredTaskIntents) {
      if (!taskIntentIds.has(requiredIntent)) failures.push(`taskIntentProfiles is missing required intent "${requiredIntent}"`);
    }
  }

  kb.vocabularies.forEach((vocabulary, vocabularyIndex) => {
    const seen = new Map<string, string>();
    vocabulary.values.forEach((entry, entryIndex) => {
      for (const value of [entry.id, ...entry.aliases]) {
        const key = value.trim().toLowerCase();
        const existing = seen.get(key);
        if (existing) {
          failures.push(
            `vocabularies[${vocabularyIndex}].values[${entryIndex}] duplicates normalized token "${value}" already owned by "${existing}"`
          );
        } else {
          seen.set(key, entry.id);
        }
      }
    });
  });

  if (failures.length > 0) {
    throw new Error(`Unknown knowledge references: ${failures.join("; ")}`);
  }
  assertScaleBandsReachable(kb.scaleBands);
}

export function getVersionInfo() {
  const kb = loadKnowledgeBase();
  return {
    appVersion: process.env.npm_package_version ?? "0.5.0",
    knowledgeVersion: kb.version,
    knowledgeLastReviewed: kb.lastReviewed,
    buildHash: process.env.BUILD_HASH ?? "dev"
  };
}
