export interface Violation {
  ruleId: string;
  component: string;
  field: string;
  value: unknown;
}

export function checkRule(rule: unknown, filePath: string): Violation[];
export function checkDocument(doc: unknown, filePath: string): Violation[];
