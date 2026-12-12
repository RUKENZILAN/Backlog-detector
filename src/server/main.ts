import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { Service } from '../core/service.ts';
import { FeedbackStore } from '../core/feedback.ts';
import { claudeJudge } from '../core/llm.ts';
import { demoConnector } from '../connectors/demo.ts';
import { jiraConnector } from '../connectors/jira.ts';
import { linearConnector } from '../connectors/linear.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
try { process.loadEnvFile(`${root}.env`); } catch { /* .env isteğe bağlı */ }
const env = process.env;
const need = (name: string) => {
  const v = env[name];
  if (!v) throw new Error(`${name} tanımlı değil (.env.example dosyasına bakın).`);
  return v;
};

const source = env.SOURCE ?? 'demo';
const connector =
  source === 'jira' ? jiraConnector({
    baseUrl: need('JIRA_BASE_URL'), email: need('JIRA_EMAIL'), token: need('JIRA_API_TOKEN'),
    project: need('JIRA_PROJECT'), boardId: need('JIRA_BOARD_ID'),
    acField: env.JIRA_AC_FIELD, pointsField: env.JIRA_POINTS_FIELD,
  })
  : source === 'linear' ? linearConnector({ apiKey: need('LINEAR_API_KEY'), teamId: need('LINEAR_TEAM_ID') })
  : source === 'demo' ? demoConnector()
  : (() => { throw new Error(`Bilinmeyen SOURCE: ${source}`); })();

// Ticket metni, yalnızca açıkça etkinleştirilirse dış modele gider.
const judge = env.LLM_ENABLED === 'true' ? (need('ANTHROPIC_API_KEY'), claudeJudge(env.LLM_MODEL || 'claude-sonnet-5-5')) : undefined;
const threshold = Number(env.CONFIDENCE_THRESHOLD ?? 0.65);
if (!(threshold >= 0 && threshold <= 1)) throw new Error('CONFIDENCE_THRESHOLD 0 ile 1 arasında olmalı.');

const store = await new FeedbackStore(`${root}data/state-${source}.json`).load();
const service = new Service({ connector, store, judge, threshold, maskTerms: (env.MASK_TERMS ?? '').split(',') });

const host = env.HOST ?? '127.0.0.1';
if (!['127.0.0.1', 'localhost'].includes(host) && !env.APP_TOKEN) throw new Error('Ağa açmak için APP_TOKEN zorunlu.');
const port = Number(env.PORT ?? 8787);
createApp(service, { token: env.APP_TOKEN, staticDir: `${root}dist` })
  .listen(port, host, () => console.log(`http://${host}:${port}  kaynak=${source} llm=${judge ? 'açık' : 'kapalı'}`));
