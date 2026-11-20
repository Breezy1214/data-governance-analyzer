import scenarios from "../lib/demo-scenarios.json";
export default scenarios as unknown as { id: string; input: Record<string, string | string[]> & { description: string } }[];
