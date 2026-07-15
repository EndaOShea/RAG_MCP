import type { WorkloadSpecificationInput } from "../../schemas/workload.js";

const required = <T>(value: T) => ({ strength: "required" as const, value });
const context = <T>(value: T) => ({ strength: "context" as const, value });

const base = {
  corpus: { documentCount: context(5000), languages: required(["en"]) },
  security: { aclStrategy: required("none" as const) }
};

export const capabilityWorkloads: Record<string, WorkloadSpecificationInput> = {
  counterargument: {
    ...base,
    task: {
      description: required("Retrieve the best counterargument addressing the same issue from an opposing stance."),
      examples: context(["Find the best opposing argument."])
    },
    reliability: { localOnly: required(true) },
    operational: { existingInfrastructure: context(["cpu"]) }
  },
  factLookup: {
    ...base,
    task: { description: required("Answer questions from our manuals.") }
  },
  claimVerification: {
    ...base,
    task: { description: required("Find evidence supporting or contradicting a claim.") }
  },
  exactIdentifier: {
    ...base,
    task: { description: required("Locate exact product codes.") }
  },
  ambiguous: {
    ...base,
    task: { description: required("Find the most relevant passage about the query.") }
  }
};
