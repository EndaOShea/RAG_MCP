import type { WorkloadSpecificationInput } from "../../schemas/workload.js";

// Realistic workloads, described the way a practitioner would describe them, used to check
// that the planner's recommendations are right and not only self-consistent. The planner's
// answer for each one is rendered into docs/scenario-review.md for a person to review; their
// verdicts live in test/fixtures/scenario-reviews.json.

const required = <T>(value: T) => ({ strength: "required" as const, value });
const context = <T>(value: T) => ({ strength: "context" as const, value });

export interface ReviewScenario {
  id: string;
  title: string;
  // What the team is building, in plain language. This is what the reviewer judges against.
  description: string;
  workload: WorkloadSpecificationInput;
}

export const reviewScenarios: ReviewScenario[] = [
  {
    id: "hr-policy-handbook",
    title: "HR policy assistant for a mid-sized company",
    description:
      "About 800 policy documents (PDF and Word) that change a few times a year. Staff ask factual questions such as how much parental leave they get. Everyone may read everything. Answers must cite the policy.",
    workload: {
      corpus: {
        documentCount: context(800), formats: required(["pdf", "docx"]),
        contentTraits: required(["citation-sensitive"]), queryTypes: context(["fact-lookup"])
      },
      security: { aclStrategy: required("none") }
    }
  },
  {
    id: "support-chatbot",
    title: "Customer support chatbot over a help centre",
    description:
      "20,000 help-centre articles in HTML, edited daily. Customers chat with follow-up questions, and the same questions come up again and again. Peak load is about 80 questions per second.",
    workload: {
      corpus: {
        documentCount: context(20000), formats: required(["html_markdown"]),
        contentTraits: required(["conversational", "repeated_questions", "freshness"]),
        queryTypes: context(["conversational", "troubleshooting"])
      },
      traffic: { peakQps: required(80) },
      ingestion: { updatesPerHour: required(40) },
      security: { aclStrategy: required("none") }
    }
  },
  {
    id: "law-firm-contracts",
    title: "Contract search for a law firm",
    description:
      "60,000 client contracts as PDFs, organised by clause. Lawyers may only see their own clients' documents, every lookup must be auditable, and each answer must point to the exact clause.",
    workload: {
      corpus: {
        documentCount: context(60000), formats: required(["pdf", "legal_contract"]),
        contentTraits: required(["structural-units", "citation-sensitive", "permissions"]),
        queryTypes: context(["fact-lookup", "exact-lookup"])
      },
      security: { aclStrategy: required("document-filter"), auditRequired: required(true) },
      operational: { businessCritical: required(true) }
    }
  },
  {
    id: "engineering-codebase",
    title: "Code assistant for an engineering team",
    description:
      "A 30,000-file code repository. Engineers ask where a function is defined, how a module works, and which code calls a given API. Exact identifiers matter.",
    workload: {
      corpus: {
        documentCount: context(30000), formats: required(["code"]),
        contentTraits: required(["code", "exact_terms"]), queryTypes: required(["code-search"])
      },
      security: { aclStrategy: required("none") }
    }
  },
  {
    id: "scanned-invoice-archive",
    title: "Question answering over scanned invoices",
    description:
      "200,000 scanned invoices and statements, mostly tables and stamps with little clean text. Finance staff ask what a specific invoice says, and the answer is often in a table cell or a figure.",
    workload: {
      constraints: required(["multimodal"]),
      corpus: {
        documentCount: context(200000), formats: required(["scanned_pdf"]),
        modalities: required(["text", "image"]), contentTraits: required(["scanned", "tables"]),
        queryTypes: required(["visual-question-answering"])
      },
      security: { aclStrategy: required("none") }
    }
  },
  {
    id: "hospital-guidelines-offline",
    title: "Clinical guideline lookup on a hospital network",
    description:
      "3,000 clinical guideline PDFs. Nothing may leave the hospital network, so everything runs locally. A wrong answer is worse than no answer, so the assistant must decline when the guidelines do not cover the question.",
    workload: {
      constraints: required(["offline"]),
      corpus: {
        documentCount: context(3000), formats: required(["pdf"]),
        contentTraits: required(["abstention", "citation-sensitive"]), queryTypes: context(["fact-lookup"])
      },
      security: { aclStrategy: required("none") },
      reliability: { localOnly: required(true) },
      quality: { abstentionAccuracy: required(0.95) },
      operational: { businessCritical: required(true) }
    }
  },
  {
    id: "literature-review",
    title: "Literature review assistant for researchers",
    description:
      "500,000 academic papers. Researchers ask open-ended questions that need findings from many papers pulled together into a cited report. They are happy to wait a few minutes for a thorough answer.",
    workload: {
      corpus: {
        documentCount: context(500000), formats: required(["academic_paper", "pdf"]),
        contentTraits: required(["synthesis", "deep-research", "citation-sensitive"]),
        queryTypes: required(["synthesis"])
      },
      security: { aclStrategy: required("none") }
    }
  },
  {
    id: "sales-analytics",
    title: "Sales questions over a product database",
    description:
      "Orders and products live in a SQL database with about 5 million rows. Managers ask for totals and comparisons, such as revenue by region last quarter. Each manager may only see their own region.",
    workload: {
      constraints: required(["structured"]),
      corpus: {
        documentCount: context(5000000), formats: required(["api_json"]),
        contentTraits: required(["sql-structured", "permissions"]),
        queryTypes: required(["aggregation", "structured-lookup"])
      },
      security: { aclStrategy: required("database-row-level-security") }
    }
  },
  {
    id: "startup-wiki",
    title: "Internal wiki for a ten-person startup",
    description:
      "About 40 wiki pages, roughly 120,000 tokens in total, that rarely change. The team wants the simplest thing that answers questions about how the company works.",
    workload: {
      corpus: {
        documentCount: context(40), totalTokens: context(120000),
        formats: required(["confluence_notion_wiki"]), queryTypes: context(["fact-lookup"])
      },
      security: { aclStrategy: required("none") },
      operational: { costSensitivity: context("high") }
    }
  },
  {
    id: "multi-tenant-saas",
    title: "Search inside a multi-tenant SaaS product",
    description:
      "2 million documents across 500 customer accounts in a shared index. One customer must never see another's data. Answers must come back within 300 ms at the 95th percentile, at up to 200 questions per second.",
    workload: {
      constraints: required(["low_latency"]),
      corpus: { documentCount: context(2000000), formats: required(["html_markdown", "pdf"]), contentTraits: required(["permissions", "high-throughput"]) },
      traffic: { peakQps: required(200) },
      latency: { p95Ms: required(300) },
      security: { tenancyModel: required("shared-schema"), tenantCount: required(500), aclStrategy: required("metadata-filter") }
    }
  },
  {
    id: "fraud-investigation",
    title: "Fraud investigation across people and companies",
    description:
      "100,000 case files, emails, and company records. Investigators ask how two people or companies are connected, which usually means following several links across different documents.",
    workload: {
      constraints: required(["graph"]),
      corpus: {
        documentCount: context(100000), formats: required(["pdf", "email_ticket"]),
        contentTraits: required(["relationships", "multi-hop"]), queryTypes: required(["multi-hop"])
      },
      security: { aclStrategy: required("none") }
    }
  },
  {
    id: "multilingual-support",
    title: "Product documentation in twelve languages",
    description:
      "80,000 documentation pages in twelve languages. A customer may ask in one language when the best answer exists only in another.",
    workload: {
      corpus: {
        documentCount: context(80000), formats: required(["html_markdown"]),
        languages: required(["en", "fr", "de", "es", "it", "pt", "nl", "pl", "ja", "ko", "zh", "ar"]),
        contentTraits: required(["multilingual"]), queryTypes: context(["fact-lookup"])
      },
      security: { aclStrategy: required("none") }
    }
  },
  {
    id: "personal-assistant-memory",
    title: "Personal assistant that remembers the user",
    description:
      "An assistant that should remember what each user told it in earlier conversations, such as preferences and ongoing projects, and update those facts when they change. About 5,000 reference documents sit alongside the memories.",
    workload: {
      corpus: {
        documentCount: context(5000), contentTraits: required(["agent-memory", "conversational"]),
        queryTypes: context(["conversational"])
      },
      security: { tenancyModel: required("shared-schema"), tenantCount: required(10000), aclStrategy: required("metadata-filter") }
    }
  },
  {
    id: "market-news",
    title: "Market intelligence over a news feed",
    description:
      "1 million news articles with about 2,000 new ones an hour. Analysts ask what happened to a company this week, so the answer must use the newest articles and respect when each event took place.",
    workload: {
      corpus: {
        documentCount: context(1000000), formats: required(["html_markdown"]),
        contentTraits: required(["temporal", "freshness"]), queryTypes: required(["temporal", "fact-lookup"])
      },
      ingestion: { createsPerHour: required(2000), freshnessSlaMs: required(600000) },
      security: { aclStrategy: required("none") }
    }
  }
];
