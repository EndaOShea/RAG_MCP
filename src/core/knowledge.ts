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
  VectorDatabaseSchema,
  type KnowledgeBase,
  type KnowledgeManifest
} from "../../schemas/knowledge.js";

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
  return cached;
}

export function loadKnowledgeBaseFromPath(path: string): KnowledgeBase {
  const raw = readFileSync(path, "utf8");
  const parsed = JSON.parse(raw) as unknown;
  const kb = parseKnowledgeData(parsed, path);
  assertUniqueIds(kb);
  assertKnowledgeReferences(kb);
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
  const failures: string[] = [];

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
  });

  if (failures.length > 0) {
    throw new Error(`Unknown knowledge references: ${failures.join("; ")}`);
  }
}

export function getVersionInfo() {
  const kb = loadKnowledgeBase();
  return {
    appVersion: process.env.npm_package_version ?? "0.1.0",
    knowledgeVersion: kb.version,
    knowledgeLastReviewed: kb.lastReviewed,
    buildHash: process.env.BUILD_HASH ?? "dev"
  };
}
