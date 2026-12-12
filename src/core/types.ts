export const RULES = ['celiski', 'olculemez-ac', 'eksik-bagimlilik', 'onceki-sprint'] as const;
export type Rule = (typeof RULES)[number];

export type Bucket = 'active' | 'backlog' | 'previous';
export type LinkType = 'blocks' | 'blocked_by' | 'relates' | 'duplicates';

export interface Ticket {
  id: string;
  key: string;
  title: string;
  description: string;
  acceptanceCriteria: string[];
  type: string;
  done: boolean;
  /** 1 = en yüksek, 4 = en düşük */
  priority: number;
  points?: number;
  bucket: Bucket;
  links: { type: LinkType; key: string }[];
  url?: string;
}

export interface Evidence { key: string; quote: string }

/** Kural motorlarının ürettiği ham bulgu (puanlanmadan önce). */
export interface Candidate {
  rule: Rule;
  ticketKey: string;
  otherKey?: string;
  confidence: number;
  problem: string;
  suggestion: string;
  evidence: Evidence[];
  source: 'kural' | 'llm' | 'kural+llm';
}

export interface Finding extends Candidate { id: string; risk: number }

export interface Connector {
  name: string;
  fetchTickets(): Promise<Ticket[]>;
  addComment(ticket: Ticket, body: string): Promise<void>;
}
