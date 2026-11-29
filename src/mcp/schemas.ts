import * as z from "zod";

const AppStatus = z.object({
  app: z.string(),
  enabled: z.boolean(),
  stack: z.enum(["sample", "personal"]),
  reachable: z.boolean(),
  tools: z.array(z.string()),
});

/** `structuredContent` of prism-mcp's `prism_status`. */
export const PrismStatus = z.object({
  detail: z.enum(["percent", "full"]),
  apps: z.array(AppStatus),
});

export type PrismStatus = z.infer<typeof PrismStatus>;
