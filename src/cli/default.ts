import chalk from 'chalk';
import { canViewAsFree, readViewAsFree, writeViewAsFree } from '../pro/view-as.js';
import { loadPro, proEntry } from '../pro/load.js';
import type { DsNote } from '../pro/types.js';
import { askAgent, type AskOptions } from '../agent/ask.js';
import { buildCatalog } from '../design-context/catalog.js';
import { parseComponentized } from '../design-context/componentize.js';
import { createCatalogFile } from '../design-context/catalog-file.js';
import { planPropSwap, propSource } from '../context/prop-swap.js';
import { planInsert } from '../context/insert-component.js';
import { checkConsistency } from '../design-context/consistency.js';
import { ignoreLook, readIgnoredLooks, unignoreLook } from '../design-context/looks-ignored.js';
import * as p from '@clack/prompts';
import { loadUserConfig, saveUserConfig, isFirstRun, type IlseMode } from '../config/user-config.js';
import { detectAgent, executeAnnotation, executeBatch, buildBatchPrompt, killAllActiveProcesses, type AgentDetection } from '../agent/executor.js';
import { startServer, broadcast, getPort, getAllowedOrigin, setOwnPorts, connectedToolbars, sendToToolbars } from '../bridge/ws-server.js';
import { screenshotsEnabled, requestScreenshot, mintRunToken, revokeRunToken, type ScreenRequest } from '../bridge/screen.js';
import { resolveAnnotation, markSent, getAnnotation, reopenAnnotation } from '../bridge/store.js';
import { createMcpHttpHandler, MCP_PATH, MCP_SCREEN_PATH } from '../mcp/http.js';
import { getLocalToken, writeServerInfo } from '../config/local-token.js';
import { createRequire } from 'node:module';
import { banner } from './banner.js';
import { Journal } from '../telemetry/journal.js';
import { detectFramework, type Framework, type FrameworkDetection } from '../setup/framework-detect.js';
import { removeIlseComponent, type RemoveResult } from '../setup/remove-component.js';
import { choseInjectedToolbar, saveInjectedToolbarChoice, readProjectRc } from '../config/project-rc.js';
import { existsSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { injectIlseComponent } from '../setup/inject-component.js';
import { detectTokens } from '../setup/token-detect.js';
import { t, detectLocale, setLocale, getLocale } from '../i18n/index.js';
import type { Annotation } from '../types.js';
import { checkForUpdate } from './update-check.js';
import { openBrowser } from './open-browser.js';
import { proLinks, temporaryAccess } from '../account/access.js';
import { dailyCheck, proUpdate } from '../account/session.js';
import { createAccountControl } from '../account/control.js';
import { startProxy, type DevTarget } from '../proxy/server.js';
import { serveToolbar } from '../proxy/toolbar.js';
import { serveBookmarklet } from '../proxy/bookmarklet.js';
import { findDevServer, waitForDevServer, pageHasToolbar, servedByIlse } from '../proxy/find-dev-server.js';
import { codePorts, projectUsesPlugin, portHolder, stopIlse, busyOptions, type PortHolder } from '../proxy/port-hints.js';
import { planProject, portIsFree, nextFreePort, startHiddenDevServer, DevServerLockedError, type SamePortPlan, type RunningDevServer } from '../proxy/same-port.js';
import { spawn } from 'node:child_process';
import { planTokenSwap, planTextSwap, applyTokenSwap, describeSwap, type SwapPlan } from '../context/token-swap.js';
import {
  takeSnapshot, diffSnapshot, discardChangeSet, reapplyChangeSet, persistUndoAt, pushUndo, popUndo, peekUndo, pushRedo, popRedo, undoState, summarizeChangeSet, type ChangeSet,
} from '../agent/changeset.js';
import { isLimitError, limitResetsAt } from '../agent/executor.js';
import { listClaudeAccounts, describeAccount, planLabel, savedAccount, type ClaudeAccount } from '../agent/claude-accounts.js';

const AGENT_NAMES: Record<string, string | undefined> = { claude: 'Claude Code', codex: 'Codex', 'cursor-agent': 'Cursor', gemini: 'Gemini CLI', none: undefined };
import { setClaudeConfigDir } from '../agent/agent-profile.js';
import { pickTier, escalateTier, resolveModel, modelTiers, expectsEdit, type Tier } from '../agent/agent-profile.js';
import { historyCount, swapMatchesScope, pagePath } from '../bridge/augment.js';
import { offPageEdits, routesImporting } from '../agent/page-check.js';
import { quickBlocker, buildQuickPrompt, runQuick } from '../agent/quick-edit.js';
import { recordChange, recordUndone, describeAnnotation, ledgerFile, ledgerSummary, appliedAnnotationIds, type LedgerPath } from '../git/ledger.js';
import { syntaxBreaks, describeBreaks, repairPrompt, type SyntaxBreak } from '../agent/verify.js';
import { checkSetup, checkChange } from '../agent/check-run.js';
import { hasProblems, checkRepairPrompt, describeReport, type CheckReport } from '../agent/project-check.js';
import type { FileChange } from '../agent/changeset.js';
import { projectDir } from '../config/project-dir.js';
import { ensureScanIgnore } from '../config/scan-ignore.js';
import { cleanPieces, reviewInput, reviewKey } from '../design-context/consistency-review.js';
import { createDs, writeDs, dsComponents, publishProblem, setDsPublish, dsZip, publishPath, readDsState, hasDs, dsTokens, dsView, addDsInstructions, dsChanges, dsInput, notesToKeep, dsNotesByName, dsPackageInfo, projectName, addDsRule, writeDsEdit, DS_DIR } from '../design-context/ds-export.js';
import { planClassEdit } from '../context/token-swap.js';
import { hasCommitContext, addCommitContext, commitContextChoice, saveCommitContextChoice, instructionsFile } from '../git/commit-context.js';

const FRAMEWORK_LABELS: Record<Framework, string> = {
  'next-app': 'Next.js (App Router)',
  'next-pages': 'Next.js (Pages Router)',
  'vite-react': 'Vite + React',
  'cra': 'Create React App',
  'remix': 'Remix',
  'astro': 'Astro',
  'unknown': '',
};

// ── Global first-run setup (mode + agent preference) ─────────────────────────

async function firstRunSetup(agent: AgentDetection): Promise<IlseMode> {
  p.intro(chalk.bold('ilse'));

  const hasAgent = agent.kind !== 'none';
  let mode: IlseMode;

  if (!hasAgent) {
    p.log.warn(t('cli.noAgent'));
    p.log.info(t('cli.clipboardFallback'));
    mode = 'clipboard';
  } else {
    const modeChoice = await p.select({
      message: t('cli.modeQuestion'),
      options: [
        {
          value: 'automatic',
          label: t('cli.modeAutomatic'),
          hint: t('cli.modeAutomaticHint', { agent: agent.kind }),
        },
        {
          value: 'mcp',
          label: t('cli.modeMcp'),
          hint: t('cli.modeMcpHint'),
        },
        {
          value: 'clipboard',
          label: t('cli.modeCopyPaste'),
          hint: t('cli.modeCopyPasteHint'),
        },
      ],
    });
    if (p.isCancel(modeChoice)) {
      p.cancel(t('cli.cancelled'));
      process.exit(0);
    }
    mode = modeChoice as IlseMode;
  }

  const addressChoice = await p.select({
    message: t('cli.addressQuestion'),
    options: [
      { value: 'same', label: t('cli.addressSame'), hint: t('cli.addressSameHint') },
      { value: 'separate', label: t('cli.addressSeparate'), hint: t('cli.addressSeparateHint') },
    ],
  });
  if (p.isCancel(addressChoice)) {
    p.cancel(t('cli.cancelled'));
    process.exit(0);
  }

  saveUserConfig({ mode, agent: agent.kind, setupDone: true, address: addressChoice as 'same' | 'separate' });
  return mode;
}

// ── Per-project setup (inject toolbar) ───────────────────────────────────────
// Runs with --inject until the project is marked as using it — independent of global setup.

async function projectSetup(): Promise<void> {
  p.intro(chalk.bold(t('cli.newProject')));

  const framework = detectFramework();
  if (framework.layoutPath && !framework.alreadyInstalled) {
    const label = FRAMEWORK_LABELS[framework.framework] || t('cli.frameworkUnknown');
    p.log.info(t('cli.detected', { framework: chalk.cyan(label) }));
    const shouldInject = await p.confirm({
      message: t('cli.injectQuestion', { component: chalk.cyan('<Ilse />') }),
      initialValue: true,
    });
    if (p.isCancel(shouldInject)) {
      p.cancel(t('cli.cancelled'));
      process.exit(0);
    }
    if (shouldInject) {
      const result = injectIlseComponent(framework.layoutPath, framework.framework);
      if (result.ok) {
        p.log.success(t('cli.injected', { path: chalk.dim(framework.layoutPath) }));
        if (result.diff && result.diff !== '(já instalado)') {
          console.log(chalk.green(result.diff.split('\n').map(l => '  ' + l).join('\n')));
        }
      } else {
        p.log.error(result.error ?? t('cli.injectError'));
        p.log.info(t('cli.addManually'));
        console.log(chalk.dim('  import { Ilse } from "ilse-design/react";'));
        console.log(chalk.dim('  <Ilse />'));
      }
    } else {
      p.log.info(t('cli.addManuallyLater'));
      console.log(chalk.dim('  import { Ilse } from "ilse-design/react";'));
      console.log(chalk.dim('  <Ilse />'));
    }
  } else if (framework.alreadyInstalled) {
    p.log.info(`${chalk.green('✓')} ${t('cli.alreadyInstalled')}`);
  } else if (framework.framework === 'unknown') {
    p.log.warn(t('cli.unknownFramework'));
    console.log(chalk.dim('  import { Ilse } from "ilse-design/react";'));
    console.log(chalk.dim('  <Ilse />'));
  }

  p.outro(chalk.bold(t('cli.ready')));
}

// ── <Ilse /> left in the layout by an older Ilse ─────────────────────────────
// Older versions always wrote <Ilse /> into the layout; now it's opt-in (--inject,
// which marks the project). Unmarked means the user never chose it: take it out,
// quietly, so the toolbar comes from the CLI and matches its version.

async function removeLegacyComponent(framework: FrameworkDetection): Promise<FrameworkDetection> {
  const cwd = process.cwd();
  const path = framework.layoutPath!;
  const rel = relative(cwd, path);
  let result: RemoveResult;
  try { result = removeIlseComponent(readFileSync(path, 'utf8'), path); } catch { result = { ok: false, reason: 'not-found' }; }
  if (!result.ok) {
    p.log.warn(t('cli.legacyFailed', { path: rel }));
    return framework;
  }
  try { writeFileSync(path, result.content, 'utf8'); } catch {
    p.log.warn(t('cli.legacyFailed', { path: rel }));
    return framework;
  }
  return { ...framework, alreadyInstalled: false };
}


// ── Formatted annotation display ─────────────────────────────────────────────

function printAnnotationHeader(a: Annotation, index: number): void {
  console.log('');
  console.log(chalk.dim(`  ─── ${t('cli.annotationN', { n: String(index + 1) })} ─────────────────────────`));
  console.log(chalk.white('  ' + a.element) + (a.component ? chalk.dim(' · ' + a.component) : ''));
  if (a.intent) console.log(chalk.dim('  intent: ') + chalk.magenta(a.intent));
  // The designer's words; Ilse's own instructions to the agent only with ILSE_DEBUG (they're long)
  const shown = process.env.ILSE_DEBUG ? a.note : a.designerNote?.trim() || a.note.split('\n')[0];
  if (shown) console.log(chalk.yellow('  "' + shown + '"'));
  if (a.rearrangeData) {
    const { selector, originalRect: o, currentRect: c } = a.rearrangeData;
    console.log(chalk.dim('  move: ') + chalk.cyan(`${selector}`) + chalk.dim(` from (${o.x},${o.y}) → (${c.x},${c.y}) Δx:${c.x - o.x} Δy:${c.y - o.y}`));
  }
  if (a.grepPattern && process.env.ILSE_DEBUG) console.log(chalk.dim('  grep: ') + chalk.dim(a.grepPattern));
}

// ── Main default command ────────────────────────────────────────────────────

function changeTotals(cs: ChangeSet): { files: number; added: number; removed: number } {
  const files = summarizeChangeSet(cs);
  return { files: files.length, added: files.reduce((n, f) => n + f.added, 0), removed: files.reduce((n, f) => n + f.removed, 0) };
}

export interface DefaultOptions {
  target?: number;    // dev server port; auto-detected when absent
  proxyPort?: number;
  inject?: boolean;   // old flow: write <Ilse /> into the layout
  mode?: IlseMode;    // override the saved mode for this run
  open?: boolean;
  /** Ask again which Claude account to use (--account) */
  chooseAccount?: boolean;
  /** Start the dev server behind Ilse, on the app's own port (--same-port) */
  samePort?: boolean;
  /** Use the separate address (:4700) for this run (--separate) */
  separate?: boolean;
  /** The app's port in same-port mode, saved for this project (--port) */
  port?: number;
}


/**
 * Same port: Ilse starts the dev script on a hidden port and takes the app's
 * own port with its proxy, so the app keeps its address (login, SSO, OAuth).
 * 'failed' leaves the caller to fall back to the separate address.
 */
/** Prompts only when someone is at the terminal; scripts and CI take the defaults */
const interactive = () => !!(process.stdin.isTTY && process.stdout.isTTY);

/** Several apps in the workspace: the one saved for this project, else ask (once) */
async function chooseApp(plans: SamePortPlan[], key: string): Promise<SamePortPlan> {
  if (plans.length === 1) return plans[0];
  const saved = loadUserConfig().projectApps?.[key];
  const known = plans.find(p => p.dir === saved);
  if (known) return known;
  if (!interactive()) return plans[0];
  const choice = await p.select({
    message: t('samePort.appQuestion'),
    options: plans.map(plan => ({ value: plan.dir, label: plan.app ?? plan.dir, hint: `${plan.framework} · :${plan.appPort}` })),
  });
  if (p.isCancel(choice)) { p.cancel(t('cli.cancelled')); process.exit(0); }
  const projectApps = { ...loadUserConfig().projectApps, [key]: choice as string };
  saveUserConfig({ projectApps });
  return plans.find(plan => plan.dir === choice)!;
}

/**
 * The app's port: --port (saved), --target (this run), the saved one, or the
 * detected one — confirmed once per project: run on it, or pick another.
 */
async function choosePort(plan: SamePortPlan, options: DefaultOptions, key: string): Promise<number> {
  const save = (port: number) => saveUserConfig({ appPorts: { ...loadUserConfig().appPorts, [key]: port } });
  if (options.port) {
    save(options.port);
    console.log(chalk.dim(`  ${t('samePort.portSaved', { port: options.port })}`));
    return options.port;
  }
  if (options.target) return options.target;
  const saved = loadUserConfig().appPorts?.[key];
  if (saved) return saved;
  if (!interactive()) return plan.appPort;
  // Taken: don't offer it — startSamePort says so and suggests a free one
  if (!(await portIsFree(plan.appPort))) return plan.appPort;
  const keep = await p.select({
    message: t('samePort.portQuestion', { url: `localhost:${plan.appPort}` }),
    options: [
      { value: 'keep', label: t('samePort.portKeep') },
      { value: 'change', label: t('samePort.portChange') },
    ],
  });
  if (p.isCancel(keep)) { p.cancel(t('cli.cancelled')); process.exit(0); }
  let port = plan.appPort;
  if (keep === 'change') {
    const answer = await p.text({
      message: t('samePort.portAsk'),
      placeholder: String(plan.appPort),
      validate: (v) => (/^\d{2,5}$/.test(v ?? '') && Number(v) > 0 && Number(v) < 65536 ? undefined : t('samePort.portInvalid')),
    });
    if (p.isCancel(answer)) { p.cancel(t('cli.cancelled')); process.exit(0); }
    port = Number(answer);
  }
  save(port);
  return port;
}

/** Who holds a taken port, in words: "another Ilse (site)", "next (other-app)" */
function describeHolder(holder: PortHolder | null): string | null {
  if (!holder) return null;
  const project = holder.dir ? basename(holder.dir) : undefined;
  if (holder.ilse) return project ? t('samePort.whoIlse', { project }) : t('samePort.whoIlseAlone');
  return project ? `${holder.program} (${project})` : holder.program;
}

/**
 * The app's port is taken by something that isn't this app's plugin: say who,
 * then offer what keeps the login working. Returns the port to run on (saved
 * for this project), or null to give up with a hint.
 */
async function chooseBusyPort(plan: SamePortPlan, key: string): Promise<number | null> {
  const busy = plan.appPort;
  const [holder, header] = await Promise.all([portHolder(busy), servedByIlse(busy)]);
  const ilse = !!holder?.ilse || header;
  const who = describeHolder(holder ? { ...holder, ilse } : null) ?? (ilse ? t('samePort.whoIlseAlone') : null);
  const ports = codePorts(plan.dir);
  const free: number[] = [];
  for (const cp of ports) if (cp.port !== busy && await portIsFree(cp.port)) free.push(cp.port);
  const nextFree = await nextFreePort(busy).catch(() => null);
  const busyLine = who ? t('samePort.busyBy', { url: `localhost:${busy}`, who }) : t('samePort.busy', { port: busy });

  if (!interactive()) {
    console.log('');
    console.log(chalk.yellow(`  ${busyLine}`));
    if (ports.length) console.log(chalk.dim(`  ${t('samePort.codePorts', { list: ports.map(cp => `:${cp.port} (${cp.sources[0]})`).join(', ') })}`));
    console.log(chalk.dim(`  ${t('samePort.busyHint')}`));
    console.log('');
    return null;
  }

  // The code doesn't say whether the login is tied to this port: ask once per project
  let loginTied = loadUserConfig().loginTied?.[key];
  if (loginTied === undefined && !ports.some(cp => cp.auth)) {
    const answer = await p.confirm({ message: t('samePort.loginQuestion', { port: busy }), initialValue: true });
    if (p.isCancel(answer)) { p.cancel(t('cli.cancelled')); process.exit(0); }
    loginTied = answer;
    saveUserConfig({ loginTied: { ...loadUserConfig().loginTied, [key]: answer } });
  }

  const options = busyOptions({ busyPort: busy, ports, free, nextFree, holderIsIlse: ilse && !!holder, loginTied });
  const recommended = options.length > 2 && options[0].kind !== 'free' ? ` ${t('samePort.recommended')}` : '';
  const choice = await p.select({
    message: busyLine,
    options: options.map((o, i) => {
      const mark = i === 0 ? recommended : '';
      switch (o.kind) {
        case 'code': return { value: i, label: t('samePort.busyUse', { url: `localhost:${o.port}` }) + mark, hint: t('samePort.fromCode', { source: o.source }) };
        case 'stop': return { value: i, label: t('samePort.stopIlse', { url: `localhost:${o.port}` }) + mark, hint: loginTied || ports.some(cp => cp.port === busy && cp.auth) ? t('samePort.loginHere') : undefined };
        case 'free': return {
          value: i,
          label: t('samePort.busyUse', { url: `localhost:${o.port}` }) + mark,
          hint: o.authPort ? (o.authSource ? t('samePort.loginWarn', { source: o.authSource, port: o.authPort }) : t('samePort.loginWarnSaid', { port: o.authPort })) : undefined,
        };
        default: return { value: i, label: t('samePort.portChange') };
      }
    }),
  });
  if (p.isCancel(choice)) { p.cancel(t('cli.cancelled')); process.exit(0); }
  const picked = options[choice as number];
  let port: number;
  if (picked.kind === 'stop') {
    console.log(chalk.dim(`  ${t('samePort.stopping')}`));
    if (!(await stopIlse(holder!, () => portIsFree(busy)))) {
      console.log(chalk.yellow(`  ${t('samePort.stopFailed')}`));
      return null;
    }
    port = busy;
  } else if (picked.kind === 'other') {
    const answer = await p.text({
      message: t('samePort.portAsk'),
      placeholder: String(nextFree ?? busy + 1),
      validate: (v) => (/^\d{2,5}$/.test(v ?? '') && Number(v) > 0 && Number(v) < 65536 ? undefined : t('samePort.portInvalid')),
    });
    if (p.isCancel(answer)) { p.cancel(t('cli.cancelled')); process.exit(0); }
    port = Number(answer);
  } else {
    port = picked.port;
  }
  saveUserConfig({ appPorts: { ...loadUserConfig().appPorts, [key]: port } });
  return port;
}

async function startSamePort(options: DefaultOptions, bridgePort: number): Promise<'same-port' | 'plugin' | 'busy' | 'failed'> {
  const key = process.cwd();
  const plans = planProject(key);
  if (plans.length === 0) {
    console.log(chalk.yellow(`  ${t('samePort.noScript')}`));
    return 'failed';
  }
  const plan = await chooseApp(plans, key);
  plan.appPort = await choosePort(plan, options, key);
  if (!(await portIsFree(plan.appPort))) {
    // Already serving the toolbar itself (Vite plugin): nothing to start, work right there
    const running = await findDevServer(process.cwd(), [plan.appPort]);
    if (running && projectUsesPlugin(plan.dir) && await pageHasToolbar(running)) {
      const url = `http://localhost:${plan.appPort}`;
      console.log('');
      console.log(chalk.dim(`  ${t('proxy.direct')} `) + chalk.bold.cyan(url));
      console.log('');
      if (options.open !== false) openBrowser(url);
      return 'plugin';
    }
    // Whatever holds the port may not even be this project — never put the toolbar over it.
    // Say who holds it and offer a port the code expects (login callbacks), saved for this project
    const choice = await chooseBusyPort(plan, key);
    if (choice !== null) return startSamePort({ ...options, port: undefined, target: choice }, bridgePort);
    return 'busy';
  }
  const where = plan.app ? ` · ${plan.app}` : '';
  console.log(chalk.dim(`  ${t('samePort.starting', { script: `npm run ${plan.script}${where}` })}`));
  let dev: RunningDevServer | undefined;
  let reused: DevTarget | undefined;
  try {
    dev = await startHiddenDevServer(plan, (line) => console.log(chalk.dim('  │ ') + line));
  } catch (err) {
    if (!(err instanceof DevServerLockedError)) {
      console.log(chalk.red(`  ✗ ${t('samePort.failed')}: ${(err as Error).message}`));
      console.log(chalk.dim(`  ${t('samePort.failedHint')}`));
      return 'failed';
    }
    // Next allows one dev server per folder. One that answers is used as is;
    // one that doesn't is stuck and only blocks — say how to stop it
    const { pid, port } = err.holder;
    reused = port !== undefined && port !== plan.appPort ? (await findDevServer(plan.dir, [port])) ?? undefined : undefined;
    if (!reused) {
      console.log(chalk.red(`  ✗ ${t('samePort.lockStuck', { pid: pid ?? '?' })}`));
      if (pid) console.log(chalk.dim(`  ${t('samePort.lockStuckHint', { pid })}`));
      return 'failed';
    }
    console.log(chalk.dim(`  ${t('samePort.lockReuse', { port: reused.port, pid: pid ?? '?' })}`));
  }
  const sayExit = ({ code, lockHolder }: { code: number | null; lockHolder?: { pid?: number } }) => {
    console.log('');
    if (lockHolder) {
      console.log(chalk.red(`  ✗ ${t('samePort.lockStuck', { pid: lockHolder.pid ?? '?' })}`));
      if (lockHolder.pid) console.log(chalk.dim(`  ${t('samePort.lockStuckHint', { pid: lockHolder.pid })}`));
    } else {
      console.log(chalk.red(`  ✗ ${t('samePort.exited', { code: String(code) })}`));
    }
  };
  dev?.onExit(sayExit);
  // The script fixed its own port and ignored the hidden one: proxy to where it is.
  // On the app's port when that's still free, else the separate address.
  const ownPort = dev?.ownPort;
  const target = reused ?? dev!.target;
  const onAppPort = ownPort === undefined || (ownPort !== plan.appPort && await portIsFree(plan.appPort));
  let url: string;
  try {
    const proxy = onAppPort
      ? await startProxy({ target, port: plan.appPort, maxPort: plan.appPort, bridgePort, dualStack: true })
      : await startProxy({ target, port: options.proxyPort, bridgePort });
    setOwnPorts([proxy.port, target.port]);
    url = `http://localhost:${proxy.port}`;
    // The server Ilse borrowed isn't hers: when it stops, the lock is free — start her own
    if (reused) watchReused(plan, reused, (next) => { proxy.setTarget(next); setOwnPorts([proxy.port, next.port]); }, sayExit);
  } catch (err) {
    dev?.stop();
    console.log(chalk.red(`  ✗ ${t('proxy.failed')}: ${(err as Error).message}`));
    return 'failed';
  }
  console.log('');
  if (ownPort !== undefined) {
    console.log(chalk.yellow(`  ${t('samePort.ownPort', { port: ownPort })}`));
    console.log(chalk.dim(`  ${t('samePort.ownPortHint', { port: ownPort, fixed: ownPort })}`));
  }
  console.log(chalk.dim(`  ${t(onAppPort ? 'samePort.open' : 'proxy.open')} `) + chalk.bold.cyan(url));
  if (onAppPort) console.log(chalk.dim(`  ${t('samePort.portHint')}`));
  console.log('');
  if (options.open !== false) openBrowser(url);
  return 'same-port';
}

/**
 * Watches a dev server Ilse is using but didn't start. Two misses in a row and it's
 * gone: Ilse starts the project's own on a hidden port and points the proxy there,
 * or says the app's server stopped.
 */
function watchReused(
  plan: SamePortPlan, reused: DevTarget,
  retarget: (target: DevTarget) => void,
  sayExit: (info: { code: number | null; lockHolder?: { pid?: number } }) => void,
): void {
  let misses = 0;
  const timer = setInterval(async () => {
    const alive = await findDevServer(plan.dir, [reused.port]);
    misses = alive ? 0 : misses + 1;
    if (misses < 2) return;
    clearInterval(timer);
    console.log('');
    console.log(chalk.yellow(`  ${t('samePort.reusedStopped', { port: reused.port })}`));
    try {
      const dev = await startHiddenDevServer(plan, (line) => console.log(chalk.dim('  │ ') + line));
      retarget(dev.target);
      dev.onExit(sayExit);
      console.log(chalk.green(`  ✓ ${t('samePort.restarted')}`));
    } catch {
      console.log(chalk.red(`  ✗ ${t('samePort.restartFailed')}`));
    }
  }, 3000);
  timer.unref();
}

/**
 * Default activation: a local proxy injects the toolbar, so the project's
 * files stay untouched. Runs in the background — the WS server is already up
 * and the dev server may start after `ilse`. When the dev server already loads
 * the toolbar itself (Vite plugin), there is no proxy: the app keeps its URL.
 */
async function startToolbarProxy(options: DefaultOptions, bridgePort: number): Promise<'proxy' | 'plugin' | 'failed'> {
  const target = options.target
    // Probe both stacks: Vite on recent Node binds `localhost` to ::1 only
    ? (await findDevServer(process.cwd(), [options.target])) ?? { host: '127.0.0.1', port: options.target }
    : await waitForDevServer(process.cwd(), {
        onWaiting: () => console.log(chalk.dim(`  ${t('proxy.waiting')}`)),
      });
  if (projectUsesPlugin(process.cwd()) && await pageHasToolbar(target)) {
    const url = `http://localhost:${target.port}`;
    console.log('');
    console.log(chalk.dim(`  ${t('proxy.direct')} `) + chalk.bold.cyan(url));
    console.log('');
    if (options.open !== false) openBrowser(url);
    return 'plugin';
  }
  try {
    const proxy = await startProxy({ target, port: options.proxyPort, bridgePort });
    setOwnPorts([proxy.port, target.port]);
    const url = `http://localhost:${proxy.port}`;
    console.log('');
    console.log(chalk.dim(`  ${t('proxy.open')} `) + chalk.bold.cyan(url) + chalk.dim(`  (${t('proxy.target')} :${target.port})`));
    console.log('');
    if (options.open !== false) openBrowser(url);
    return 'proxy';
  } catch (err) {
    console.log(chalk.red(`  ✗ ${t('proxy.failed')}: ${(err as Error).message}`));
    return 'failed';
  }
}

/** A picture of the page from the designer's tab, for the agent (`src/bridge/screen.ts`) */
function takeScreenshot(req: ScreenRequest) {
  if (!screenshotsEnabled()) return Promise.resolve({ ok: false as const, error: 'Screenshots are switched off (ILSE_SCREENSHOT=0)' });
  return requestScreenshot(req, { send: sendToToolbars });
}

/**
 * The spawned agent's way to look at its own work: Ilse's screenshot tool, with a
 * token made for this run. None when switched off or no toolbar tab is open to draw
 * the page — the prompt then says nothing about looking.
 */
function openScreenAccess(): { access: { url: string; token: string }; close: () => void } | undefined {
  if (!screenshotsEnabled() || connectedToolbars() === 0) return undefined;
  const token = mintRunToken();
  return {
    access: { url: `http://127.0.0.1:${getPort()}${MCP_SCREEN_PATH}`, token },
    close: () => revokeRunToken(token),
  };
}

/** The trial (or the crew's time) is over: what happened, how to keep Pro, who to talk to */
export function printAccessEnded(): void {
  const links = proLinks(getLocale() === 'pt' ? 'pt' : 'en');
  console.log(chalk.yellow(`  ${t('account.ended')}`));
  console.log(`  ${t('account.endedBuy')} ${chalk.cyan(links.buy)}`);
  console.log(`  ${t('account.endedTalk')} ${chalk.cyan(links.talk)}`);
}

export async function defaultCommand(options: DefaultOptions = {}): Promise<void> {
  // Initialize locale from config or system
  const config0 = loadUserConfig();
  const locale = config0.locale ?? detectLocale();
  setLocale(locale);
  if (!config0.locale) saveUserConfig({ locale });

  // Fire update check in parallel — never blocks startup
  const updatePromise = checkForUpdate();
  // Signed in only: once a day, the installed versions go to the site and the license comes back renewed
  const accountPromise = loadPro().then((p) =>
    dailyCheck({ ilseVersion: (createRequire(import.meta.url)('../../package.json') as { version: string }).version, proVersion: p?.version ?? null }),
  ).catch(() => 'unreachable' as const);

  const agent = detectAgent();
  let config = loadUserConfig();

  // Global first run — choose mode/agent preference once
  if (isFirstRun()) {
    const mode = await firstRunSetup(agent);
    config = { ...config, mode, setupDone: true };
  }

  if (options.mode) config = { ...config, mode: options.mode };

  // Toolbar: proxy by default (nothing written to the project). The old
  // flow — writing <Ilse /> into the layout — is opt-in with --inject.
  let framework = detectFramework();
  if (options.inject && !choseInjectedToolbar(process.cwd())) {
    await projectSetup();
  }
  if (options.inject) saveInjectedToolbarChoice(process.cwd());
  else if (framework.alreadyInstalled && !choseInjectedToolbar(process.cwd())) {
    framework = await removeLegacyComponent(framework);
  }
  const useProxy = !options.inject && !framework.alreadyInstalled;

  // Claude account: one machine can hold several logins (CLAUDE_CONFIG_DIR). With
  // more than one, the designer picks per project — once — and every run uses it.
  let agentAccount: ClaudeAccount | undefined;
  if (agent.kind === 'claude' && config.mode === 'automatic') {
    const accounts = await listClaudeAccounts(agent.command);
    const saved = savedAccount(accounts, loadUserConfig().claudeAccounts?.[process.cwd()]);
    if (accounts.length === 1) agentAccount = accounts[0];
    else if (accounts.length > 1) {
      agentAccount = !options.chooseAccount ? saved : undefined;
      if (!agentAccount && process.stdin.isTTY) {
        const pick = await p.select({
          message: t('cli.accountQuestion'),
          options: accounts.map((a, i) => ({ value: i, label: describeAccount(a), hint: a.configDir ?? '~/.claude' })),
          initialValue: Math.max(0, accounts.indexOf(saved ?? accounts[0])),
        });
        if (!p.isCancel(pick)) agentAccount = accounts[pick as number];
      }
      agentAccount ??= accounts.find(a => (a.configDir ?? null) === (process.env.CLAUDE_CONFIG_DIR ?? null)) ?? accounts[0];
      const all = loadUserConfig().claudeAccounts ?? {};
      saveUserConfig({ claudeAccounts: { ...all, [process.cwd()]: agentAccount.configDir ?? '' } });
    }
    if (agentAccount) setClaudeConfigDir(agentAccount.configDir);
  }

  // Commits: the project's agent should know Ilse's edits are meant to go in (asked once)
  if (process.stdin.isTTY && ledgerFile(process.cwd()) && !hasCommitContext(process.cwd()) && commitContextChoice(process.cwd()) === undefined) {
    const target = instructionsFile(process.cwd());
    const ok = await p.confirm({
      message: t('cli.commitContextQuestion', { file: chalk.cyan(target.path.split('/').pop()!) }),
      initialValue: true,
    });
    if (!p.isCancel(ok)) {
      if (ok) p.log.success(t('cli.commitContextAdded', { path: chalk.dim(addCommitContext(process.cwd())) }));
      saveCommitContextChoice(process.cwd(), !!ok);
    }
  }

  // Detect DS tokens
  const tokenResult = detectTokens();
  const detectedTokens = tokenResult.tokens;

  // Header
  console.log('');
  for (const line of banner((createRequire(import.meta.url)('../../package.json') as { version: string }).version, t('cli.tagline'))) console.log(line);
  console.log('');
  console.log(chalk.dim(`  ${t('cli.listening')}`));
  console.log(chalk.dim(`  ${t('cli.annotateHint')}`));
  console.log('');

  if (config.mode === 'mcp') {
    console.log(chalk.dim(`  ${t('cli.modeLabel')}: `) + chalk.green(t('cli.modeMcpLabel')));
  } else if (config.mode === 'automatic' && agent.kind !== 'none') {
    console.log(chalk.dim(`  ${t('cli.modeLabel')}: `) + chalk.green(t('cli.modeAutoLabel')) + chalk.dim(` · ${t('cli.agentLabel')}: `) + chalk.cyan(agent.kind)
      + (agentAccount ? chalk.dim(' · ') + chalk.cyan(describeAccount(agentAccount)) : ''));
    if (agentAccount) console.log(chalk.dim(`  ${t('cli.accountHint')}`));
  } else {
    console.log(chalk.dim(`  ${t('cli.modeLabel')}: `) + chalk.yellow(t('cli.modeClipboardLabel')));
  }

  if (detectedTokens.length > 0) {
    console.log(chalk.dim('  DS: ') + chalk.magenta(`${detectedTokens.length} tokens`) + chalk.dim(` (${tokenResult.source})`));
    if (tokenResult.libraries.length > 0) {
      console.log(chalk.dim('  Libs: ') + chalk.dim(tokenResult.libraries.join(', ')));
    }
  }
  // Update notification (non-blocking — result may already be ready)
  const update = await updatePromise;
  if (update?.hasUpdate) {
    console.log(chalk.yellow(`  ↑ ${t('cli.updateAvailable', { version: update.latest })}`) + chalk.dim(` · ${update.install}`));
  }
  const account = await accountPromise;
  if (account === 'replaced' || account === 'revoked') console.log(chalk.yellow(`  ${t(`account.${account}`)}`));
  if (account === 'renewed') console.log(chalk.green(`  ✓ ${t('account.renewed')}`));
  if (account === 'ended') printAccessEnded();
  const newPro = proUpdate((await loadPro())?.version);
  if (newPro) console.log(chalk.yellow(`  ↑ ${t('account.proUpdate', { version: newPro })}`) + chalk.dim(' · npx ilse-design@latest upgrade'));

  // Port printed after startServer() — placeholder updated below
  console.log('');

  let annotationCount = 0;

  // Session resume: track Claude session id across invocations for persistent context
  let claudeSessionId: string | undefined;
  // Fresh session per batch by default. Resuming re-sends the whole earlier
  // conversation (every read, grep, reply) on every turn — the journal showed
  // resumed batches costing more with half the turns. Continuity comes from the
  // compact Ilse history in the prompt instead. ILSE_RESUME=1 to compare.
  const resumeSessions = process.env.ILSE_RESUME === '1';

  // Stop flag: set when designer clicks Stop, cleared after batch handles it
  let userStopped = false;

  // Debounce: buffer annotations arriving within BATCH_WINDOW ms, then process together
  const BATCH_WINDOW = 800;
  let pendingBuffer: Annotation[] = [];
  let batchTimer: ReturnType<typeof setTimeout> | null = null;

  const flushBuffer = async () => {
    if (pendingBuffer.length === 0) return;
    const toProcess = pendingBuffer;
    pendingBuffer = [];
    batchTimer = null;

    if (toProcess.length === 1) {
      await handleAnnotation(toProcess[0]);
    } else {
      await handleBatchInternal(toProcess);
    }
  };

  const scheduleBatch = (annotation: Annotation) => {
    journal.received(annotation);
    // Chat, analyze and panel edits are immediate — panel edits usually become
    // a class swap without an agent, and the journal showed the 800ms batch
    // window was nearly all of their latency
    if (annotation.intent === 'chat' || annotation.intent === 'analyze' || annotation.intent === 'style') {
      void handleBatchInternal([annotation]);
      return;
    }
    pendingBuffer.push(annotation);
    if (batchTimer) clearTimeout(batchTimer);
    batchTimer = setTimeout(() => { void flushBuffer(); }, BATCH_WINDOW);
  };

  const handleAnnotation = async (annotation: Annotation) => {
    // Single annotation → use batch (same code path) to benefit from session resume + stream-json
    await handleBatchInternal([annotation]);
  };

  const cwdRoot = process.cwd();
  // Undo survives a restart: the stacks live in Ilse's folder for this project
  if (process.env.ILSE_UNDO_SAVE !== '0') persistUndoAt(join(projectDir(cwdRoot), 'undo.json'));

  // Journal: timings, tokens and outcomes per annotation (Settings → Logs)
  const journal = new Journal({
    ilseVersion: (createRequire(import.meta.url)('../../package.json') as { version: string }).version,
    framework: framework.framework,
    mode: config.mode,
    agent: agent.kind,
    toolbar: useProxy ? 'proxy' : 'component',
  });
  // The settings header counts this session's model runs; keep it current
  journal.onModelRun = () => setImmediate(() => broadcast({ type: 'agent-usage', ...journal.modelUsage() }));
  const resolveAndLog = (id: string, summary: string) => {
    const resolved = resolveAnnotation(id, summary);
    if (resolved) journal.resolved(id);
    return resolved;
  };
  let batchSeq = 0;
  // Each annotation's header prints once, even when the quick path hands it to the agent
  const announced = new Set<string>();
  const announce = (ann: Annotation) => {
    if (announced.has(ann.id)) return;
    announced.add(ann.id);
    annotationCount++;
    printAnnotationHeader(ann, annotationCount - 1);
  };

  // The agent's account hit its usage limit: every run until it resets would fail
  // the same way. Stop spawning, say so once with the time, send annotations back
  // to pending so the designer can resend them later.
  let agentLimit: { message: string; until: Date } | null = null;
  const limitActive = () => {
    if (agentLimit && Date.now() >= agentLimit.until.getTime()) agentLimit = null;
    return agentLimit !== null;
  };
  const limitNotice = () => t('cli.agentLimit', {
    time: agentLimit!.until.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    account: agentAccount ? describeAccount(agentAccount) : agent.kind,
  });
  // Annotations held while the limit lasts — sent again on their own when it resets
  let waiting: Annotation[] = [];
  let resumeTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleResume = () => {
    if (resumeTimer || !agentLimit) return;
    // A little past the reset, so the first run doesn't race it
    resumeTimer = setTimeout(() => {
      resumeTimer = null;
      agentLimit = null;
      const again = waiting;
      waiting = [];
      if (again.length === 0) return;
      console.log(chalk.dim('  ') + chalk.cyan('▶') + chalk.dim(` ${t('cli.agentResume', { count: again.length })}`));
      for (const a of again) broadcast({ type: 'status', id: a.id, status: 'sent' });
      void handleBatchInternal(again);
    }, Math.max(0, agentLimit.until.getTime() - Date.now()) + 30_000);
  };
  const tripLimit = (message: string) => {
    if (limitActive()) return;
    agentLimit = { message, until: limitResetsAt(message) ?? new Date(Date.now() + 10 * 60_000) };
    console.log(chalk.dim('  ') + chalk.yellow('⏸') + ' ' + chalk.yellow(limitNotice()) + chalk.dim(` (${message})`));
  };
  const deferForLimit = (annotations: Annotation[]) => {
    for (const ann of annotations) {
      if (waiting.some(w => w.id === ann.id)) continue;
      waiting.push(ann);
      broadcast({ type: 'deferred', id: ann.id, message: limitNotice() });
    }
    console.log(chalk.dim('  ') + chalk.yellow('⏸') + chalk.dim(` ${t('cli.agentLimitDeferred', { count: annotations.length })}`));
    scheduleResume();
  };
  let currentBatchId: string | undefined;

  // Every batch that touched files can be undone from the toolbar (button or ⌘Z)
  let lastModel: string | undefined;
  // Pro keeps the DS alive: set once Pro is loaded, called after every change that lands
  let dsAfterChange: () => void = () => {};
  const recordUndo = (cs: ChangeSet, path: LedgerPath) => {
    pushUndo(cs);
    broadcast({ type: 'undo-state', ...undoState() });
    // The code changed: the toolbar watches whether the page repaints, and asks for a reload if it doesn't
    // `writtenAt`: the batch's last write. The agent writes a file several times (seen live: <Badge> first,
    // its import a moment later) and the dev server renders each one; errors before it aren't the change's
    let writtenAt = 0;
    for (const f of cs.files) { try { writtenAt = Math.max(writtenAt, statSync(join(cwdRoot, f.path)).mtimeMs); } catch { /* deleted */ } }
    broadcast({ type: 'code-changed', changeSetId: cs.id, annotationIds: cs.annotationIds, files: cs.files.map(f => f.path), ...(writtenAt ? { writtenAt: Math.floor(writtenAt) } : {}) });
    dsAfterChange();
    // For whoever commits next: what changed, and the designer's reason (.git/ilse/changes.jsonl)
    recordChange(cwdRoot, cs, {
      path,
      batch: path === 'swap' ? undefined : currentBatchId,
      agent: path === 'agent' ? agent.kind : undefined,
      model: path === 'agent' ? lastModel ?? 'default' : undefined,
      annotations: cs.annotationIds.map(id => describeAnnotation(getAnnotation(id), id)),
    });
  };

  // Property-panel edits that map cleanly to a Tailwind class: no agent at all
  const applySwaps = (annotations: Annotation[]): Annotation[] => {
    const rest: Annotation[] = [];
    for (const ann of annotations) {
      // A component dropped from the catalog: written next to its anchor when nothing is left to decide
      if (ann.insert) {
        // Dropping components is the catalog's (Pro); without it the agent still gets the request
        if (!proServer?.catalog) { journal.swap(ann.id, false, 'catálogo é do Pro'); rest.push(ann); continue; }
        const alone = !ann.designerNote && !ann.styleData?.changes.length && !ann.textEdit && !ann.propEdit && !ann.remove && !ann.rearrangeData;
        const res = alone ? planInsert(ann, cwdRoot) : { ok: false as const, reason: 'inserir com outros pedidos' };
        if (!res.ok) { journal.swap(ann.id, false, res.reason); rest.push(ann); continue; }
        commitSwap(ann, res.plan);
        continue;
      }
      // A variant picked in the Component section: the prop rewritten where this instance is written
      if (ann.propEdit) {
        const alone = !ann.designerNote && !ann.styleData?.changes.length && !ann.textEdit && !ann.remove && !ann.rearrangeData;
        const res = !alone ? { ok: false as const, reason: 'props com outros pedidos' }
          : ann.scope && !swapMatchesScope(ann) ? { ok: false as const, reason: `escopo: ${ann.scope.choice}` }
          : planPropSwap(ann.propEdit, cwdRoot);
        if (!res.ok) { journal.swap(ann.id, false, res.reason); rest.push(ann); continue; }
        commitSwap(ann, res.plan);
        continue;
      }
      // Text only (no panel styles, nothing written): straight into the JSX when it's literal there
      if (ann.textEdit) {
        const simple = !ann.designerNote && !ann.styleData?.changes.length && !ann.remove && !ann.rearrangeData
          && (!ann.scope || swapMatchesScope(ann));
        const res = simple ? planTextSwap(ann, cwdRoot) : { ok: false as const, reason: 'texto com outros pedidos' };
        if (!res.ok) { journal.swap(ann.id, false, res.reason); rest.push(ann); continue; }
        commitSwap(ann, res.plan);
        continue;
      }
      if (ann.intent !== 'style' || !ann.styleData?.changes.length) { rest.push(ann); continue; }
      // The designer also wrote something ("aplique em todos os cards") — that needs
      // an agent to read it; a class swap would apply the panel values and drop the words
      if (ann.designerNote) { journal.swap(ann.id, false, 'nota do designer'); rest.push(ann); continue; }
      // A class swap edits the JSX where the element is written. That is "all of them"
      // when it's inside the component, "just this one" when it's at the usage. Any
      // other combination needs the agent (an override at the usage, or the definition).
      if (ann.scope && !swapMatchesScope(ann)) { journal.swap(ann.id, false, `escopo: ${ann.scope.choice}`); rest.push(ann); continue; }
      const res = planTokenSwap(ann, cwdRoot);
      if (!res.ok) {
        journal.swap(ann.id, false, res.reason);
        if (process.env.ILSE_DEBUG) console.log(chalk.dim(`  [swap] ${ann.id}: ${res.reason} → agente`));
        rest.push(ann);
        continue;
      }
      commitSwap(ann, res.plan);
    }
    return rest;
  };
  const commitSwap = (ann: Annotation, plan: SwapPlan) => {
    announce(ann);
    applyTokenSwap(plan, cwdRoot);
    journal.swap(ann.id, true);
    const summary = describeSwap(plan);
    console.log(chalk.dim('  ') + chalk.green('✓') + ' ' + chalk.dim(`#${ann.id}`) + ' ' + summary);
    const resolved = resolveAndLog(ann.id, summary);
    if (resolved) broadcast({ type: 'resolved', annotation: resolved });
    recordUndo({
      id: `sw-${ann.id}`,
      annotationIds: [ann.id],
      label: summary,
      files: [{ path: plan.file, before: plan.before, after: plan.after }],
      createdAt: Date.now(),
    }, 'swap');
  };

  // Quick path: the fast model answers "which classes" as JSON, Ilse applies it.
  // One call instead of an agent loop; anything bigger falls through to the agent.
  const applyQuick = async (annotations: Annotation[]): Promise<Annotation[]> => {
    if (config.mode !== 'automatic' || agent.kind !== 'claude' || !agent.command) return annotations;
    const rest: Annotation[] = [];
    const tokenNames = detectedTokens.map(tk => tk.name.replace(/^(color|spacing|typography)\./, '')).filter(n => n.length < 40);
    const model = resolveModel('fast', modelTiers(cwdRoot, agent.kind));
    const eligible: Annotation[] = [];
    for (const ann of annotations) {
      const blocker = quickBlocker(ann, cwdRoot);
      if (!blocker) { eligible.push(ann); continue; }
      journal.quick(ann.id, false, blocker);
      if (process.env.ILSE_DEBUG) console.log(chalk.dim(`  [quick] ${ann.id}: ${blocker} → agente`));
      rest.push(ann);
    }
    if (eligible.length === 0) return rest;

    // Ask for every decision at once — the batch waits for the slowest, not the
    // sum. Files are written afterwards, one at a time, each plan re-read from disk.
    lastModel = model;
    const attempts = await Promise.all(eligible.map(async (ann) => {
      const batchId = `q${++batchSeq}`;
      announce(ann);
      journal.history(ann.id, historyCount(ann, cwdRoot));
      journal.batchStart(batchId, [ann.id], 'quick', agent.kind, false, { model });
      const res = await runQuick(buildQuickPrompt(ann, cwdRoot, tokenNames), model, agent.command!, cwdRoot);
      if (res.raw) journal.agentEvent(batchId, { ...res.raw, type: 'result' });
      return { ann, batchId, res };
    }));

    const limited = attempts.find(a => isLimitError(a.res.error));
    if (limited) tripLimit(limited.res.error!);

    for (const { ann, batchId, res } of attempts) {
      const d = res.decision;
      const plan = res.ok && d && !d.needsAgent ? planClassEdit(ann, cwdRoot, d.remove, d.add) : null;
      if (!plan?.ok) {
        const why = !res.ok ? res.error : d?.needsAgent ? (d.reason || 'precisa do agente') : plan && !plan.ok ? plan.reason : '—';
        journal.batchEnd(batchId, { ok: false, error: `→ agente: ${why}` });
        journal.quick(ann.id, false, why);
        if (process.env.ILSE_DEBUG) console.log(chalk.dim(`  [quick] ${ann.id}: ${why} → agente`));
        rest.push(ann);
        continue;
      }
      applyTokenSwap(plan.plan, cwdRoot);
      journal.batchEnd(batchId, { ok: true });
      const summary = `${d!.remove.join(' ') || '∅'} → ${d!.add.join(' ') || '∅'} em ${plan.plan.file}:${plan.plan.line}`;
      console.log(chalk.dim('  ') + chalk.green('✓') + ' ' + chalk.dim(`#${ann.id}`) + ' ' + summary + chalk.dim(` (${t('cli.quick')})`));
      const resolved = resolveAndLog(ann.id, d!.reason || summary);
      if (resolved) broadcast({ type: 'resolved', annotation: resolved });
      currentBatchId = batchId;
      recordUndo({
        id: `q-${ann.id}`,
        annotationIds: [ann.id],
        label: d!.reason || summary,
        files: [{ path: plan.plan.file, before: plan.plan.before, after: plan.plan.after }],
        createdAt: Date.now(),
      }, 'quick');
      journal.batchChanges(batchId, { files: 1, added: d!.add.length, removed: d!.remove.length });
    }
    return rest;
  };

  const handleBatchInternal = async (incoming: Annotation[]) => {
    for (const a of incoming) journal.received(a);
    // Before swaps and quick edits too: the project's checks judge the whole batch
    const checking = config.mode === 'automatic' && !!checkSetup(cwdRoot, readProjectRc(cwdRoot));
    const beforeBatch = checking ? takeSnapshot(cwdRoot) : null;
    const annotations = await applyQuick(applySwaps(incoming));
    if (annotations.length === 0) {
      if (beforeBatch) await checkSwaps(incoming, beforeBatch);
      return;
    }
    if (limitActive()) { deferForLimit(annotations); return; }

    if (config.mode === 'mcp') {
      // The user's agent pulls these through MCP (ilse_watch) — nothing to run here
      for (const ann of annotations) { announce(ann); }
      console.log(chalk.dim('  ') + chalk.cyan('◌') + chalk.dim(` ${t('cli.mcpWaiting', { count: annotations.length })}`));
      return;
    }
    // Claimed by the spawned agent — an MCP client must not pick them up too
    markSent(annotations.map(a => a.id));

    const willEdit = config.mode === 'automatic' && agent.kind !== 'none';
    const snapshot = willEdit ? takeSnapshot(cwdRoot) : null;
    let failedCheck: CheckReport | null = null;
    try {
      failedCheck = await runAgentBatch(annotations, {
        changes: () => { const from = beforeBatch ?? snapshot; return from ? diffSnapshot(from, [])?.files ?? [] : []; },
        touched: () => !!snapshot && !!diffSnapshot(snapshot, []),
        broken: () => snapshot ? syntaxBreaks(diffSnapshot(snapshot, [])?.files ?? []) : [],
        revert: () => { const cs = snapshot && diffSnapshot(snapshot, []); if (cs) discardChangeSet(cs, cwdRoot); },
      });
    } finally {
      const cs = snapshot ? diffSnapshot(snapshot, annotations.map(a => a.id)) : null;
      if (cs) {
        cs.label = annotations.map(a => a.note?.trim() || a.element).filter(Boolean).join(' · ').slice(0, 80);
        recordUndo(cs, 'agent');
        if (currentBatchId) journal.batchChanges(currentBatchId, changeTotals(cs));
        warnIfOffPage(cs, annotations, currentBatchId);
        if (failedCheck) warnCheckFailed(cs, failedCheck);
        // Findings from `ilse test` the agent just worked on: test their pages again to confirm
        const fromTest = annotations.flatMap(a => a.testFinding ? [a.testFinding] : []);
        const origin = getAllowedOrigin();
        if (fromTest.length > 0 && origin) proServer?.retest?.(fromTest, origin);
      }
    }
  };

  /**
   * The run edited components and none of them renders on the page the notes were
   * made on: it changed another screen. Say so — in the terminal and on the
   * toolbar, with undo and "redo on this page" — instead of a plain "done".
   */
  const warnIfOffPage = (cs: ChangeSet, annotations: Annotation[], batchId: string | undefined) => {
    const page = annotations.flatMap(a => a.pageComponents ?? []);
    const off = offPageEdits(cs.files, page, paths => routesImporting(paths, cwdRoot));
    if (!off) return;
    const names = off.files.map(f => f.split('/').pop()).join(', ');
    console.log(chalk.dim('  ') + chalk.yellow('⚠') + ' ' + t('cli.offPage', { files: names })
      + (off.routes.length ? chalk.dim(` · ${t('cli.offPageRoutes', { routes: off.routes.join(', ') })}`) : ''));
    if (batchId) journal.batchOffPage(batchId);
    broadcast({ type: 'off-page', changeSetId: cs.id, annotationIds: cs.annotationIds, files: off.files, routes: off.routes });
  };

  /**
   * Class swaps and quick edits need no agent, but a test can still pin the class
   * they changed. Broken: the agent fixes it like any other batch's, as its own undo step.
   */
  const checkSwaps = async (annotations: Annotation[], before: ReturnType<typeof takeSnapshot>) => {
    if (!diffSnapshot(before, [])) return;
    const since = takeSnapshot(cwdRoot);
    const model = agent.kind !== 'none' ? resolveModel(pickTier(annotations), modelTiers(cwdRoot, agent.kind)) : undefined;
    const { failed } = await checkAndRepair(annotations, () => diffSnapshot(before, [])?.files ?? [], { batchId: `c${++batchSeq}`, model });
    const fix = diffSnapshot(since, annotations.map(a => a.id));
    if (fix) { fix.label = t('cli.checkRepaired'); recordUndo(fix, 'agent'); }
    const top = peekUndo();
    if (failed && top) warnCheckFailed(top, failed);
    broadcast({ type: 'thinking-end', text: failed ? t('cli.thinkingError') : fix ? t('cli.checkRepaired') : t('cli.checkOk') });
  };

  /** The checks still fail after the repair turns: the change stays, the designer decides */
  const warnCheckFailed = (cs: ChangeSet, report: CheckReport) => {
    const problems = describeReport(report);
    console.log(chalk.dim('  ') + chalk.yellow('⚠') + ' ' + t('cli.checkFailed', { count: problems.length }));
    for (const p of problems.slice(0, 8)) console.log(chalk.dim(`      ${p}`));
    broadcast({ type: 'check-failed', changeSetId: cs.id, annotationIds: cs.annotationIds, problems: problems.slice(0, 5), count: problems.length });
  };

  /**
   * The project's typecheck and the tests that cover the change. What the change
   * broke goes back to the agent, up to MAX_CHECK_REPAIRS turns; what still fails
   * after that is returned (the caller warns, the designer keeps or undoes).
   */
  const MAX_CHECK_REPAIRS = 2;
  // One check at a time: a run of panel tweaks would otherwise start a typecheck and a test run each
  let checkQueue: Promise<unknown> = Promise.resolve();
  const checkAndRepair = (...args: Parameters<typeof checkAndRepairNow>) => {
    const next = checkQueue.then(() => checkAndRepairNow(...args));
    checkQueue = next.catch(() => undefined);
    return next;
  };
  const checkAndRepairNow = async (annotations: Annotation[], changes: () => FileChange[], run: { batchId: string; sessionId?: string; model?: string }): Promise<{ failed: CheckReport | null; sessionId?: string; batchId: string }> => {
    const setup = checkSetup(cwdRoot, readProjectRc(cwdRoot));
    let { batchId, sessionId } = run;
    if (!setup) return { failed: null, sessionId, batchId };
    const canRepair = config.mode === 'automatic' && agent.kind !== 'none';
    for (let turn = 0; ; turn++) {
      const files = changes();
      if (files.length === 0) return { failed: null, sessionId, batchId };
      broadcast({ type: 'thinking', text: t('cli.checking'), activity: 'think' });
      console.log(chalk.dim('  ') + chalk.cyan('◌') + chalk.dim(` ${t('cli.checking')}`));
      const report = await checkChange(cwdRoot, files, setup);
      const problems = describeReport(report).length;
      journal.batchCheck(batchId, { ms: report.ms, problems, typecheck: report.ran.types, tests: report.ran.tests });
      if (!hasProblems(report)) {
        console.log(chalk.dim('  ') + chalk.green('✓') + chalk.dim(` ${turn > 0 ? t('cli.checkRepaired') : t('cli.checkPassed', { seconds: (report.ms / 1000).toFixed(1) })}`));
        return { failed: null, sessionId, batchId };
      }
      if (turn === MAX_CHECK_REPAIRS || userStopped || !canRepair) return { failed: report, sessionId, batchId };
      console.log(chalk.dim('  ') + chalk.yellow('⚠') + chalk.dim(` ${t('cli.checkRepair', { count: problems })}`));
      journal.batchEnd(batchId, { ok: false, error: 'check' });
      batchId = `b${++batchSeq}`;
      currentBatchId = batchId;
      journal.batchStart(batchId, annotations.map(a => a.id), 'agent', agent.kind, !!sessionId, { model: run.model });
      const repair = await executeBatch(annotations, agent, {
        sessionId,
        model: run.model,
        prompt: checkRepairPrompt(report, annotations.map(a => a.note ?? '')),
        onEvent: (event) => journal.agentEvent(batchId, event),
        onThinking: (text, activity) => broadcast({ type: 'thinking', text, activity }),
      });
      if (repair.sessionId) sessionId = repair.sessionId;
      if (!repair.ok || userStopped) return { failed: report, sessionId, batchId };
    }
  };

  const handleRedoHere = (changeSetId: string) => {
    const cs = peekUndo();
    if (!cs || cs.id !== changeSetId) return;
    const edited = cs.files.map(f => f.path);
    handleUndo();
    for (const id of cs.annotationIds) {
      const ann = getAnnotation(id);
      if (!ann) continue;
      const page = pagePath(ann.environment?.url);
      // Agent-facing: what went wrong last time, so the same match isn't made twice
      const hint = `Ilse: the last attempt edited ${edited.join(', ')} — none of it renders on this page — and was undone. Make the change on this page${page ? ` (${page})` : ''}, in the element and source given above.`;
      const again = reopenAnnotation(id, `${ann.note}\n\n${hint}`);
      if (again) scheduleBatch(again);
    }
  };

  const handleUndo = (changeSetId?: string) => {
    if (changeSetId && peekUndo()?.id !== changeSetId) return;
    const cs = popUndo();
    if (!cs) return;
    const { restored, conflicts } = discardChangeSet(cs, cwdRoot);
    console.log(chalk.dim('  ') + chalk.yellow('↺') + chalk.dim(` ${t('undo.done', { count: restored.length })}`)
      + (cs.label ? chalk.dim(` — ${cs.label}`) : '')
      + (conflicts.length ? chalk.yellow(` · ${t('undo.conflicts')}: ${conflicts.join(', ')}`) : ''));
    journal.undone(cs.annotationIds);
    recordUndone(cwdRoot, cs.id);
    // Only a clean undo can be redone — with conflicts the files are in a mixed state
    if (conflicts.length === 0) pushRedo(cs);
    broadcast({ type: 'undone', annotationIds: cs.annotationIds, restored, conflicts });
    broadcast({ type: 'undo-state', ...undoState() });
  };

  const handleRedo = () => {
    const cs = popRedo();
    if (!cs) return;
    const { restored, conflicts } = reapplyChangeSet(cs, cwdRoot);
    console.log(chalk.dim('  ') + chalk.cyan('↻') + chalk.dim(` ${t('redo.done', { count: restored.length })}`)
      + (cs.label ? chalk.dim(` — ${cs.label}`) : '')
      + (conflicts.length ? chalk.yellow(` · ${t('undo.conflicts')}: ${conflicts.join(', ')}`) : ''));
    if (restored.length > 0) {
      pushUndo(cs, true);
      recordChange(cwdRoot, cs, { path: 'agent', annotations: cs.annotationIds.map(id => describeAnnotation(getAnnotation(id), id)) });
    }
    broadcast({ type: 'redone', annotationIds: cs.annotationIds, restored, conflicts });
    broadcast({ type: 'undo-state', ...undoState() });
  };

  const runAgentBatch = async (annotations: Annotation[], opts: {
    /** What the batch has changed so far, against the files before it */
    changes?: () => FileChange[];
    touched?: () => boolean;
    /** Files the batch left unparseable (they parsed before it) */
    broken?: () => SyntaxBreak[];
    /** Put every file back as it was before the batch */
    revert?: () => void;
  } = {}): Promise<CheckReport | null> => {
    if (annotations.length === 0) return null;
    let failedCheck: CheckReport | null = null;

    // Print all headers first
    for (const ann of annotations) {
      announce(ann);
    }

    if (config.mode === 'automatic' && agent.kind !== 'none') {
      console.log('');
      const isEphemeral = annotations.some(a => a.intent === 'chat' || a.intent === 'analyze');
      const resumeId = resumeSessions && !isEphemeral ? claudeSessionId : undefined;
      const sessionNote = resumeId && agent.kind === 'claude' ? chalk.dim(` [${t('cli.sessionResumed')}]`) : '';
      console.log(chalk.dim('  ') + chalk.cyan('●') + chalk.dim(` ${t('cli.invoking', { agent: agent.kind, count: annotations.length })}`) + sessionNote);

      // Debug: log the full prompt sent to the agent
      if (process.env.ILSE_DEBUG) {
        const debugPrompt = buildBatchPrompt(annotations, { isResume: !!resumeId });
        console.log(chalk.dim('\n  ─── PROMPT DEBUG ─────────────────────────'));
        console.log(chalk.dim(debugPrompt.split('\n').map(l => '  ' + l).join('\n')));
        console.log(chalk.dim('  ─── END PROMPT ───────────────────────────\n'));
      }

      const resolvedIds = new Set<string>();
      // For single-annotation batches, defer resolve until process exits
      // so the pixel overlay stays visible throughout the entire edit.
      const isSingle = annotations.length === 1;
      const deferredSummaries = new Map<string, string>();

      // The cheapest tier that does the job (fast/strong/default, mapped per agent in
      // .ilserc.json). A run that changes no file when an edit was asked for is
      // retried once, one tier up — if that tier is a different model.
      for (const a of annotations) journal.history(a.id, historyCount(a, cwdRoot));
      const tiers = modelTiers(cwdRoot, agent.kind);
      let tier: Tier = pickTier(annotations);
      let model = resolveModel(tier, tiers);
      lastModel = model;
      let escalated = false;
      let batchId = `b${++batchSeq}`;
      currentBatchId = batchId;
      journal.batchStart(batchId, annotations.map(a => a.id), 'agent', agent.kind, !!resumeId, { model });
      if (process.env.ILSE_DEBUG) console.log(chalk.dim(`  [model] ${tier} → ${model ?? 'default'}`));
      const run = (sessionId: string | undefined) => {
        const look = openScreenAccess();
        return executeBatch(annotations, agent, {
        sessionId,
        model,
        screen: look?.access,
        onEvent: (event) => journal.agentEvent(batchId, event),
        onProgress: (id, summary) => {
          if (isSingle) {
            // Defer — just log and store summary
            deferredSummaries.set(id, summary);
            console.log(chalk.dim('  ') + chalk.yellow('◐') + ' ' + chalk.dim(`#${id}`) + ' ' + summary);
          } else {
            // Multi-batch: resolve progressively
            resolvedIds.add(id);
            console.log(chalk.dim('  ') + chalk.green('✓') + ' ' + chalk.dim(`#${id}`) + ' ' + summary);
            const resolved = resolveAndLog(id, summary);
            if (resolved) broadcast({ type: 'resolved', annotation: resolved });
          }
        },
        onThinking: (text, activity) => {
          broadcast({ type: 'thinking', text, activity });
        },
      }).finally(() => look?.close());
      };
      let result = await run(resumeId);

      const upTier = escalateTier(tier);
      const up = upTier ? resolveModel(upTier, tiers) : undefined;
      if (result.ok && !userStopped && upTier && up !== model && expectsEdit(annotations) && opts.touched && !opts.touched()) {
        journal.batchEnd(batchId, { ok: false, error: 'no file changed' });
        console.log(chalk.dim('  ') + chalk.yellow('↑') + chalk.dim(` ${t('cli.escalate', { from: model ?? 'default', to: up ?? 'default' })}`));
        tier = upTier;
        model = up;
        lastModel = model;
        escalated = true;
        batchId = `b${++batchSeq}`;
        currentBatchId = batchId;
        deferredSummaries.clear();
        journal.batchStart(batchId, annotations.map(a => a.id), 'agent', agent.kind, false, { model, escalated });
        result = await run(undefined); // fresh: the failed run's history would only weigh it down
      }

      // The agent can't build the project, so Ilse checks what it wrote parses.
      // Broken: one repair turn in the same session; still broken: undo the batch.
      let reverted: string | undefined;
      let breaks = result.ok && !userStopped && opts.broken ? opts.broken() : [];
      if (breaks.length > 0) {
        journal.batchEnd(batchId, { ok: false, error: 'syntax' });
        console.log(chalk.dim('  ') + chalk.yellow('⚠') + chalk.dim(` ${t('cli.syntaxRepair', { where: describeBreaks(breaks) })}`));
        batchId = `b${++batchSeq}`;
        currentBatchId = batchId;
        deferredSummaries.clear();
        journal.batchStart(batchId, annotations.map(a => a.id), 'agent', agent.kind, !!result.sessionId, { model });
        const repair = await executeBatch(annotations, agent, {
          sessionId: result.sessionId,
          model,
          prompt: repairPrompt(breaks),
          onEvent: (event) => journal.agentEvent(batchId, event),
          onThinking: (text, activity) => broadcast({ type: 'thinking', text, activity }),
        });
        breaks = repair.ok && !userStopped ? opts.broken!() : breaks;
        if (repair.sessionId) result = { ...result, sessionId: repair.sessionId };
        if (breaks.length > 0) {
          opts.revert?.();
          reverted = t('cli.syntaxReverted', { where: describeBreaks(breaks) });
          result = { ...result, ok: false, error: reverted };
        } else {
          console.log(chalk.dim('  ') + chalk.green('✓') + chalk.dim(` ${t('cli.syntaxRepaired')}`));
        }
      }

      // It parses; does the project still pass its typecheck and the tests that cover it?
      if (result.ok && !userStopped && !reverted && opts.changes) {
        const checked = await checkAndRepair(annotations, opts.changes, { batchId, sessionId: result.sessionId, model });
        batchId = checked.batchId;
        failedCheck = checked.failed;
        if (checked.sessionId) result = { ...result, sessionId: checked.sessionId };
      }

      journal.batchEnd(batchId, { ok: result.ok, error: reverted ? 'syntax' : result.error, stopped: userStopped });

      // Update session ID for next invocation (only from real annotations, not chat/analyze)
      if (result.sessionId && !isEphemeral) {
        claudeSessionId = result.sessionId;
      }

      if (result.ok) {
        const seconds = (result.durationMs / 1000).toFixed(1);
        // "Make it a component": the agent's line names what it made; the catalog, read again,
        // confirms it and counts its uses. The toolbar shows it in a card to keep or rename
        for (const ann of annotations) {
          if (ann.intent !== 'componentize') continue;
          const made = parseComponentized(result.summaries.get(ann.id));
          const entry = made ? buildCatalog(cwdRoot).find(c => c.name === made.name && !c.library) : undefined;
          const summary = made ? t('cli.componentized', { name: made.name }) : t('toolbar.resolved');
          deferredSummaries.set(ann.id, summary);
          if (made) broadcast({ type: 'componentized', id: ann.id, ...made, ...(entry ? { file: entry.source, uses: entry.uses, listed: true } : { listed: false }) });
        }
        // Resolve deferred single-annotation batches now that process exited
        for (const [id, summary] of deferredSummaries) {
          resolvedIds.add(id);
          console.log(chalk.dim('  ') + chalk.green('✓') + ' ' + chalk.dim(`#${id}`) + ' ' + summary);
          const resolved = resolveAndLog(id, summary);
          if (resolved) broadcast({ type: 'resolved', annotation: resolved });
        }
        // Fallback: any annotation not reported progressively, resolve now
        for (const ann of annotations) {
          if (!resolvedIds.has(ann.id)) {
            const summary = result.summaries.get(ann.id) ?? t('toolbar.resolved');
            console.log(chalk.dim('  ') + chalk.green('✓') + ' ' + chalk.dim(`#${ann.id}`) + ' ' + summary);
            const resolved = resolveAndLog(ann.id, summary);
            if (resolved) broadcast({ type: 'resolved', annotation: resolved });
          }
        }
        console.log(chalk.dim('  ') + chalk.green('✓') + chalk.dim(` ${t('cli.done', { seconds })}`));

        // Token usage — only in debug mode
        if (result.tokenUsage && process.env.ILSE_DEBUG) {
          const u = result.tokenUsage;
          const totalInput = u.inputTokens + u.cacheReadTokens + u.cacheCreationTokens;
          const cacheHitRate = totalInput > 0 ? Math.round((u.cacheReadTokens / totalInput) * 100) : 0;
          console.log(chalk.dim('  ') + chalk.dim(`  tokens: ${totalInput} in (${u.cacheReadTokens} cached ${cacheHitRate}%) · ${u.outputTokens} out · $${u.totalCostUsd.toFixed(4)}${u.isResume ? ' [resume]' : ' [fresh]'}`));
        }

        // Farewell — small delay so the last tool-use message has a breath,
        // then show a friendly Ilse closing line in the thinking stack.
        const farewells = [
          t('cli.farewell1'),
          t('cli.farewell2'),
          t('cli.farewell3'),
        ];
        const farewell = farewells[Math.floor(Math.random() * farewells.length)];
        setTimeout(() => {
          broadcast({ type: 'thinking-end', text: farewell });
        }, 900);
      } else if (userStopped) {
        // User clicked Stop — already handled by handleStop, just reset the flag
        userStopped = false;
        // Invalidate session — stopped mid-execution, context is unreliable
        claudeSessionId = undefined;
      } else {
        if (isLimitError(result.error)) {
          // Out of quota mid-batch: these wait for the reset like the ones after them
          tripLimit(result.error!);
          deferForLimit(annotations.filter(a => !resolvedIds.has(a.id)));
        } else {
          console.log(chalk.dim('  ') + chalk.red('✗') + ' ' + (result.error ?? t('cli.batchError')));
          for (const ann of annotations) {
            // Reverted: even what was reported done along the way is gone
            if (reverted || !resolvedIds.has(ann.id)) {
              broadcast({ type: 'error', id: ann.id, message: result.error ?? 'Erro ao executar batch' });
            }
          }
        }
        // Unblock the thinking stack — otherwise the last tool-use message
        // would sit there forever until the 2-min safety timer kicks in.
        setTimeout(() => {
          broadcast({ type: 'thinking-end', text: t('cli.thinkingError') });
        }, 600);
      }
    }
    return failedCheck;
  };

  const handleStop = () => {
    userStopped = true;
    killAllActiveProcesses();
    console.log(chalk.dim('  ') + chalk.yellow('■') + chalk.dim(` ${t('cli.stopped')}`));
    broadcast({ type: 'stopped', seq: 0 });
    broadcast({ type: 'thinking-end', text: t('cli.stopped') });
  };

  // ── MCP: the user's agent pulls annotations (Claude Desktop, Cursor, …) ──
  // Claimed batches get the same undo treatment as spawned ones: snapshot on
  // claim, diff when the agent has resolved all of them (or claims again).
  let mcpClaim: { snapshot: ReturnType<typeof takeSnapshot>; ids: string[]; open: Set<string> } | null = null;
  const closeMcpClaim = () => {
    if (!mcpClaim) return;
    const cs = diffSnapshot(mcpClaim.snapshot, mcpClaim.ids);
    mcpClaim = null;
    if (currentBatchId?.startsWith('m')) {
      if (cs) journal.batchChanges(currentBatchId, changeTotals(cs));
      journal.batchEnd(currentBatchId, { ok: true });
    }
    if (cs) {
      cs.label = cs.annotationIds.map(id => getAnnotation(id)?.resolvedSummary).filter(Boolean).join(' · ').slice(0, 80) || 'MCP';
      recordUndo(cs, 'mcp');
      warnIfOffPage(cs, cs.annotationIds.flatMap(id => getAnnotation(id) ?? []), currentBatchId?.startsWith('m') ? currentBatchId : undefined);
    }
  };
  // MCP: the user's agent drives its own turns, so the checks' findings go back
  // to it in the answer to ilse_resolve, and it resolves again once they're fixed
  let mcpCheck: { snapshot: ReturnType<typeof takeSnapshot>; ids: string[]; since: ReturnType<typeof takeSnapshot>; turns: number } | null = null;
  const checkMcpChange = async (): Promise<string | undefined> => {
    const run = mcpCheck;
    if (!run) return;
    const setup = checkSetup(cwdRoot, readProjectRc(cwdRoot));
    // Edits made to fix the checks are their own undo step
    const fix = diffSnapshot(run.since, run.ids);
    if (fix) { fix.label = t('cli.checkRepaired'); recordUndo(fix, 'mcp'); }
    const files = diffSnapshot(run.snapshot, [])?.files ?? [];
    if (!setup || files.length === 0) { mcpCheck = null; return; }
    console.log(chalk.dim('  ') + chalk.cyan('◌') + chalk.dim(` ${t('cli.checking')}`));
    const report = await checkChange(cwdRoot, files, setup);
    if (!hasProblems(report)) {
      mcpCheck = null;
      console.log(chalk.dim('  ') + chalk.green('✓') + chalk.dim(` ${run.turns > 0 ? t('cli.checkRepaired') : t('cli.checkPassed', { seconds: (report.ms / 1000).toFixed(1) })}`));
      return;
    }
    const top = peekUndo();
    if (run.turns >= MAX_CHECK_REPAIRS) {
      mcpCheck = null;
      if (top) warnCheckFailed(top, report);
      return 'The project\'s checks still fail; the designer was told and decides whether to keep the change. Move on.';
    }
    console.log(chalk.dim('  ') + chalk.yellow('⚠') + chalk.dim(` ${t('cli.checkRepair', { count: describeReport(report).length })}`));
    mcpCheck = { ...run, since: takeSnapshot(cwdRoot), turns: run.turns + 1 };
    return `${checkRepairPrompt(report, run.ids.map(id => getAnnotation(id)?.note ?? ""))}\n\nThen call ilse_resolve for ${run.ids[0]} again.`;
  };

  const version = (createRequire(import.meta.url)('../../package.json') as { version: string }).version;
  const localToken = getLocalToken();
  const mcpHandler = createMcpHttpHandler({
    version,
    token: localToken,
    hooks: {
      screenshot: takeScreenshot,
      onClaim: (anns) => {
        closeMcpClaim();
        mcpCheck = null;
        for (const a of anns) journal.received(a);
        currentBatchId = `m${++batchSeq}`;
        journal.batchStart(currentBatchId, anns.map(a => a.id), 'mcp', 'mcp');
        mcpClaim = { snapshot: takeSnapshot(cwdRoot), ids: anns.map(a => a.id), open: new Set(anns.map(a => a.id)) };
        console.log(chalk.dim('  ') + chalk.cyan('●') + chalk.dim(` ${t('cli.mcpClaimed', { count: anns.length })}`));
        for (const a of anns) broadcast({ type: 'status', id: a.id, status: 'sent' });
      },
      onResolved: async (a) => {
        journal.resolved(a.id);
        console.log(chalk.dim('  ') + chalk.green('✓') + ' ' + chalk.dim(`#${a.id}`) + ' ' + (a.resolvedSummary ?? ''));
        broadcast({ type: 'resolved', annotation: a });
        if (mcpClaim?.open.delete(a.id) && mcpClaim.open.size === 0) {
          const { snapshot, ids } = mcpClaim;
          closeMcpClaim();
          mcpCheck = { snapshot, ids, since: takeSnapshot(cwdRoot), turns: 0 };
          return checkMcpChange();
        }
        // The agent fixed what the checks found and resolved again
        if (mcpCheck?.ids.includes(a.id)) return checkMcpChange();
      },
    },
  });

  // Test mode from the toolbar is Ilse Pro's: the page asks, Pro runs it. Without Pro, none of these hooks exist
  const pro = await loadPro();
  const loadedPro = pro?.server?.({
    cwd: process.cwd(),
    locale: getLocale() === 'pt' ? 'pt' : 'en',
    askAgent: (prompt, opts) => askAgent(process.cwd(), prompt, opts),
    consistency: () => checkConsistency(process.cwd()),
    send: broadcast,
    log: (line, tone) => {
      const retest = /^retest:(\d+):(\d+)$/.exec(line);
      const summary = /^summary:(\d+):(\d+):(.*)$/.exec(line);
      const journey = /^journey:(.*):(\w+)(?:\/(\w+))?$/.exec(line);
      const text = line === 'no-browser' ? `${t('test.noBrowser')} npx playwright install chromium`
        : line === 'login-saved' ? `✓ ${t('test.loginSaved')}`
        : line === 'test-stopped' ? t('test.stopped')
        : retest ? t('test.retest', { fixed: retest[1], still: retest[2] })
        : summary ? `${t('test.summary', { count: summary[1], pages: summary[2] })} · ${summary[3]}`
        // journey:<goal>:<desktop>[/<mobile>]
        : journey ? `${journey[2] !== 'stuck' && journey[3] !== 'stuck' ? '✓' : '✗'} ${t('test.journey')} ${journey[1]}` : line;
      console.log(tone === 'warn' ? chalk.yellow(`  ${text}`) : chalk.dim(`  ${text}`));
    },
  });
  // The owner can switch Pro off (toolbar → settings badge) to see what Free gets on this machine
  const ownerCanSwitch = canViewAsFree(loadedPro?.plan);
  let viewAsFree = ownerCanSwitch && readViewAsFree();
  // Pro for a while (trial, crew): it turns off when the time is up, also with Ilse left running.
  // Checked by the hour: a timer for the whole wait would stop while the computer sleeps
  const accessTimer = loadedPro && temporaryAccess() ? setInterval(async () => {
    if (!temporaryAccess()?.ended) return;
    clearInterval(accessTimer);
    // Bought with Ilse open: the new license comes back here and Pro stays on
    if (await dailyCheck({ ilseVersion: (createRequire(import.meta.url)('../../package.json') as { version: string }).version, proVersion: (await loadPro())?.version ?? null }) === 'renewed') return;
    proServer = undefined;
    printAccessEnded();
    broadcast({ type: 'pro_ended' });
  }, 60 * 60 * 1000) : undefined;
  accessTimer?.unref();
  // Read on every use, so the switch takes effect without restarting
  let proServer = viewAsFree ? undefined : loadedPro;
  // Pro: the DS follows the code by itself — after a change and on start, whenever what the code
  // has differs from what the DS says (a component that shouldn't be there, the person removes).
  // Only new or changed components ask the agent for their notes; the rest is rewritten without AI
  let dsTimer: NodeJS.Timeout | undefined;
  let dsWriting = false;
  const refreshDs = () => {
    if (dsTimer) clearTimeout(dsTimer);
    // Waits for a batch's last files; several changes close together write it once
    dsTimer = setTimeout(async () => {
      dsTimer = undefined;
      if (!proServer || !pro?.dsFormats || !hasDs(cwdRoot)) return;
      if (dsWriting) { refreshDs(); return; }
      try {
        const catalog = buildCatalog(cwdRoot);
        const tokens = detectTokens(cwdRoot).tokens;
        const ch = dsChanges(cwdRoot, catalog, tokens);
        if (!ch || !(ch.added.length + ch.removed.length + ch.changed.length + ch.tokens.length)) return;
        dsWriting = true;
        broadcast({ type: 'ds_updating', changes: ch });
        // Written now without AI; the notes of what's new come after, batch by batch
        await createDs(cwdRoot, catalog, tokens, { formats: pro.dsFormats });
        broadcast({ type: 'ds_updated', changes: ch });
        describeDs();
      } catch { broadcast({ type: 'ds_updated', failed: true }); } finally { dsWriting = false; }
    }, 4000);
  };
  // Pro: each component's "when to use", by the user's agent, after the DS is written — the DS
  // doesn't wait for it (hundreds of components are many minutes). The most used first; each
  // batch that lands is written at once, so a stop halfway keeps what came, and the next run
  // (this one again, or the next start) asks only for what's still missing
  let describing = false;
  const describeDs = () => {
    if (describing || !proServer || !pro?.dsNotes || !hasDs(cwdRoot)) return;
    const catalog = buildCatalog(cwdRoot);
    const tokens = detectTokens(cwdRoot).tokens;
    const missing = notesToKeep(cwdRoot, catalog).stale;
    if (!missing.length) return;
    describing = true;
    const ask = (prompt: string, opts?: AskOptions) => askAgent(cwdRoot, prompt, opts);
    const write = (notes: Record<string, DsNote>) => {
      if (!Object.keys(notes).length) return;
      try { writeDs(cwdRoot, catalog, tokens, pro.dsFormats, { ...notesToKeep(cwdRoot, catalog).kept, ...notes }); } catch { /* unwritable now: the next batch tries again */ }
    };
    const first = dsComponents(missing).slice(0, 24).map(c => c.name);
    broadcast({ type: 'ds_progress', phase: 'notes', done: 0, total: missing.length, next: first });
    const input = dsInput(cwdRoot, join(cwdRoot, DS_DIR), projectName(cwdRoot), missing, dsTokens(tokens, cwdRoot));
    let got = 0;
    void pro.dsNotes(input, ask, (notes, done, total, next) => {
      got += Object.keys(notes).length;
      write(notes);
      broadcast({ type: 'ds_progress', phase: 'notes', done, total, next, got });
    })
      // A Pro without onBatch answers only at the end: written then
      .then(all => { if (!got) { write(all); got = Object.keys(all).length; } })
      .catch(() => { /* the agent failed: what landed is written, the rest is asked next time */ })
      .finally(() => {
        describing = false;
        broadcast({ type: 'ds_progress', phase: 'done', got, missing: missing.length - got });
      });
  };
  dsAfterChange = refreshDs;
  // Before the dev server (same-port starts it next) reads the project: Ilse's folder is never a source
  if (existsSync(join(cwdRoot, '.ilse'))) ensureScanIgnore(cwdRoot);
  refreshDs();
  // A run stopped halfway (Ilse closed while the agent described): what's missing is asked again
  setTimeout(describeDs, 8000);
  // The Consistency tab's reviews, per screen, while this ilse runs
  const reviewCache = new Map<string, unknown[] | { findings: unknown[]; decisions?: unknown[] }>();

  // Settings → Sign in to Ilse Pro: the same login as `ilse login`, the toolbar only sees its state
  const proAccount = createAccountControl({
    locale: () => (loadUserConfig().locale === 'en' ? 'en' : 'pt'),
    broadcast: (state) => broadcast({ type: 'pro_account', state }),
    openBrowser,
    proActive: !!proServer,
    proInstalled: existsSync(proEntry()),
    installPro: async () => {
      const { upgradePro } = await import('../pro/upgrade.js');
      const r = await upgradePro();
      if (r.status !== 'installed' && r.status !== 'up-to-date') return false;
      // The account page shows Pro on this machine now, not at the next start's check
      await dailyCheck({ ilseVersion: (createRequire(import.meta.url)('../../package.json') as { version: string }).version, proVersion: r.version }).catch(() => undefined);
      return true;
    },
  });

  const server = await startServer({
    // The toolbar for pages that load it from this port rather than the proxy:
    // the Vite plugin's middleware, the bookmarklet, the browser extension
    httpHandler: (req, res) => serveToolbar(req, res, { bridgePort: getPort() ?? undefined })
      || serveBookmarklet(req, res, getPort()!)
      || mcpHandler(req, res),
    onAnnotation: scheduleBatch,
    onBatch: handleBatchInternal,
    onStop: handleStop,
    onUndo: handleUndo,
    onRedoHere: handleRedoHere,
    onRedo: handleRedo,
    getLogs: () => ({ json: journal.toJSON(), markdown: journal.toMarkdown() }),
    // Pro's test findings, shown in the toolbar's page scan
    getFindings: () => proServer?.getFindings?.() ?? { at: null, findings: [] },
    decideFinding: (id, decision) => proServer?.decideFinding?.(id, decision) ?? false,
    testControl: (action, origin, options) => proServer?.testControl?.(action, origin, options),
    journeys: (action, origin) => proServer?.journeys?.(action, origin),
    getMemory: () => ({
      design: ledgerSummary(cwdRoot),
      // null: Pro is there but older than the memory screen; absent pro: test mode asleep
      pro: !!proServer?.testControl,
      test: proServer?.getMemory?.() ?? null,
      looks: readIgnoredLooks(cwdRoot),
    }),
    ignoreLook: (id, label) => ignoreLook(cwdRoot, id, label),
    unignoreLook: (id) => unignoreLook(cwdRoot, id),
    // The code's components are read for everyone (the Component section); copies are Pro's
    getCatalog: () => {
      const entries = buildCatalog(cwdRoot);
      const tokens = detectTokens(cwdRoot).tokens;
      return {
        entries,
        snapshots: proServer?.catalog?.snapshots() ?? {},
        ignoredLooks: readIgnoredLooks(cwdRoot),
        // Why each component exists, shown (and edited) on its card in the Library
        notes: dsNotesByName(cwdRoot, entries),
        // The Library: "Create design system" until .ilse/ds exists, then "Export".
        // Pro keeps it alive: what changed since it was written, for the person to approve
        ds: {
          exists: hasDs(cwdRoot), tokens: dsTokens(tokens, cwdRoot).length, formats: !!(proServer && pro?.dsFormats),
          // Connected to a DS package (`@acme/ui`): it is the DS, the Library shows it instead of "Create"
          package: dsPackageInfo(cwdRoot),
          ...(proServer && pro?.dsFormats ? { changes: dsChanges(cwdRoot, entries, tokens) } : {}),
        },
      };
    },
    propSource: (edit) => propSource(edit, cwdRoot),
    catalogFile: () => {
      if (!proServer?.catalog) return null;
      const areas = new Set(buildCatalog(cwdRoot).flatMap(e => e.layer === 'product' && e.feature ? [e.feature] : []));
      const res = createCatalogFile(cwdRoot, [...areas], getLocale() === 'pt' ? 'pt' : 'en');
      return { path: relative(cwdRoot, res.path), created: res.created };
    },
    saveSnapshots: (items) => { proServer?.catalog?.saveSnapshots(items); },
    // Create DS, only when asked, no AI: DESIGN.md is Free; Pro adds tokens.json and the registry
    // (not while the owner views as Free — proServer is off then)
    // Create DS / Export: written at once, no AI, saying what it read; with Pro the notes come after
    dsExport: async () => {
      const catalog = buildCatalog(cwdRoot);
      const tokens = detectTokens(cwdRoot).tokens;
      broadcast({ type: 'ds_progress', phase: 'read', components: dsComponents(catalog).length, tokens: tokens.length });
      const out = await createDs(cwdRoot, catalog, tokens, proServer ? { formats: pro?.dsFormats } : undefined);
      setTimeout(describeDs, 0);
      return out;
    },
    dsAgents: () => addDsInstructions(cwdRoot),
    dsPublish: (to) => {
      const problem = to === null ? null : publishProblem(cwdRoot, to);
      if (problem) return { error: problem };
      const catalog = buildCatalog(cwdRoot);
      try {
        setDsPublish(cwdRoot, to, { components: dsComponents(catalog).length, tokens: dsTokens(detectTokens(cwdRoot).tokens, cwdRoot).length });
        return {};
      } catch (e) { return { error: (e as Error).message === 'no-ds' ? 'no-ds' : 'failed' }; }
    },
    dsZip: () => {
      if (!hasDs(cwdRoot)) return null;
      const catalog = buildCatalog(cwdRoot);
      return dsZip(cwdRoot, { components: dsComponents(catalog).length, tokens: dsTokens(detectTokens(cwdRoot).tokens, cwdRoot).length });
    },
    dsReveal: () => {
      const to = readDsState(cwdRoot)?.publishTo;
      if (!to) return;
      const dir = publishPath(cwdRoot, to);
      const [cmd, args] = process.platform === 'darwin' ? ['open', [dir]] : process.platform === 'win32' ? ['explorer', [dir]] : ['xdg-open', [dir]];
      spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
    },
    dsCheck: async () => {
      if (!proServer || !pro?.dsCheck || !hasDs(cwdRoot)) return null;
      const catalog = buildCatalog(cwdRoot);
      const tokens = dsTokens(detectTokens(cwdRoot).tokens, cwdRoot);
      const input = dsInput(cwdRoot, join(cwdRoot, DS_DIR), projectName(cwdRoot), catalog, tokens, notesToKeep(cwdRoot, catalog).kept);
      const designMd = readFileSync(join(cwdRoot, DS_DIR, 'DESIGN.md'), 'utf8');
      return pro.dsCheck({ ...input, designMd }, (prompt, opts) => askAgent(cwdRoot, prompt, opts));
    },
    // The Consistency tab: opening it asks the user's agent once per screen (route + its pieces); ↻ asks again
    consistencyReview: async (req, fresh) => {
      if (!proServer || !pro?.consistencyReview) return null;
      const pieces = cleanPieces(req.pieces);
      if (!pieces.length) return [];
      const input = reviewInput(cwdRoot, buildCatalog(cwdRoot), dsTokens(detectTokens(cwdRoot).tokens, cwdRoot), { route: req.route, pieces, known: req.known, ignored: req.ignored, decide: req.decide }, projectName(cwdRoot), getLocale() === 'pt' ? 'pt' : 'en');
      // Keyed by the code too: after a fix the same screen is asked again, about the new code
      const key = reviewKey(req.key, input);
      if (!fresh && reviewCache.has(key)) return reviewCache.get(key)!;
      const found = await pro.consistencyReview(input, (prompt, opts) => askAgent(cwdRoot, prompt, { timeoutMs: 240_000, ...opts }));
      reviewCache.set(key, found);
      return found;
    },
    dsRule: async (rules) => {
      if (!rules.map(rule => addDsRule(cwdRoot, rule)).some(Boolean)) return;
      // Written again with the rule; the notes are kept (same contracts), so no new question to the agent
      await createDs(cwdRoot, buildCatalog(cwdRoot), detectTokens(cwdRoot).tokens, proServer ? { formats: pro?.dsFormats } : undefined);
    },
    dsView: () => dsView(cwdRoot, buildCatalog(cwdRoot), detectTokens(cwdRoot).tokens, !!(proServer && pro?.dsFormats)),
    // The person's words win: written now, the DS rewritten with them (no AI: the other notes are kept)
    dsEdit: async (kind, name, fields) => {
      writeDsEdit(cwdRoot, kind, name, fields);
      if (hasDs(cwdRoot)) await createDs(cwdRoot, buildCatalog(cwdRoot), detectTokens(cwdRoot).tokens, proServer ? { formats: pro?.dsFormats } : undefined);
    },
    dsSuggest: async (name) => {
      if (!proServer || !pro?.dsNotes) return null;
      const catalog = buildCatalog(cwdRoot);
      const one = catalog.filter(c => c.name === name && !c.library);
      if (!one.length) return null;
      const notes = await pro.dsNotes(dsInput(cwdRoot, join(cwdRoot, DS_DIR), projectName(cwdRoot), one, dsTokens(detectTokens(cwdRoot).tokens, cwdRoot)), (prompt, opts) => askAgent(cwdRoot, prompt, opts));
      return notes[name]?.whenToUse ? notes[name] : null;
    },
    undoDecision: (id) => proServer?.undoDecision?.(id) ?? false,
    forgetTestMemory: () => proServer?.forgetMemory?.(),
    onViewAsFree: (free) => {
      if (!ownerCanSwitch) return;
      viewAsFree = free;
      writeViewAsFree(free);
      proServer = free ? undefined : loadedPro;
      console.log(chalk.dim(`  ${t(free ? 'cli.viewAsFree' : 'cli.viewAsPro')}`));
    },
    appliedIds: () => appliedAnnotationIds(cwdRoot),
    proAccount,
    connectExtras: () => ({
      proAccount: proAccount.state(),
      // The toolbar shows test mode awake only when Pro can run it
      pro: { test: !!proServer?.testControl, journeys: !!proServer?.journeys, catalog: !!proServer?.catalog },
      // The owner's switch: the badge in settings flips Pro ↔ Free
      ...(ownerCanSwitch ? { owner: { viewAsFree } } : {}),
      undo: undoState(),
      mcp: { url: `http://localhost:${getPort()}${MCP_PATH}`, token: localToken },
      ...(agentAccount ? { account: describeAccount(agentAccount) } : {}),
      // Settings header: who runs the changes, on which plan, and how much this session
      agent: {
        name: AGENT_NAMES[agent.kind] ?? agent.kind,
        email: agentAccount?.email,
        plan: agentAccount ? planLabel(agentAccount) : undefined,
        ...journal.modelUsage(),
      },
    }),
    tokens: detectedTokens,
    libraries: tokenResult.libraries,
  });

  if (!server) {
    console.log(chalk.red(`  ✗ ${t('cli.noPort')}`));
    process.exit(1);
  }

  // The bridge port is plumbing (toolbar ↔ CLI): only worth showing when debugging.
  // The MCP endpoint only matters when the agent pulls annotations over MCP.
  if (process.env.ILSE_DEBUG) console.log(chalk.dim('  ws://localhost:' + getPort()));
  if (config.mode === 'mcp' || process.env.ILSE_DEBUG) {
    console.log(chalk.dim(`  MCP: http://localhost:${getPort()}${MCP_PATH}  (${t('cli.mcpHint')})`));
  }
  writeServerInfo(getPort()!);

  // Same port unless the setup chose the separate address, or a flag says otherwise for this run
  const samePort = options.separate ? false : options.samePort || (loadUserConfig().address ?? 'same') === 'same';
  if (useProxy && samePort) {
    void startSamePort(options, getPort()!).then((how) => {
      if (how === 'same-port' || how === 'plugin') { journal.session.toolbar = how; return; }
      // The port is taken by a server Ilse didn't start: say so and stop, rather than guess whose it is
      if (how === 'busy') process.exit(1);
      // No dev script, or it didn't come up: the separate address still works
      void startToolbarProxy(options, getPort()!).then((h) => { if (h === 'plugin') journal.session.toolbar = 'plugin'; });
    });
  } else if (useProxy) {
    void startToolbarProxy(options, getPort()!).then((how) => {
      if (how === 'plugin') journal.session.toolbar = 'plugin';
    });
  } else if (framework.alreadyInstalled) {
    console.log(chalk.dim(`  ${t('proxy.componentInstalled')}`));
  }

  // Keep process alive (pending promise isn't enough without active I/O handles)
  process.stdin.resume();

  let sigintCount = 0;
  process.on('SIGINT', () => {
    sigintCount++;
    if (sigintCount === 1) {
      console.log('\n' + chalk.yellow(`  ${t('cli.stopping')}`));
      killAllActiveProcesses();
      console.log(chalk.dim(`  ${t('cli.ctrlcAgain')}`));
    } else {
      console.log('\n' + chalk.dim(`  ${t('cli.bye')}`));
      process.exit(0);
    }
  });

  // Closed by kill or by its terminal: exit for real, so `process.on('exit')` stops the
  // dev server Ilse started — else it stays behind holding the project's lock
  for (const sig of ['SIGTERM', 'SIGHUP'] as const) {
    process.on(sig, () => { killAllActiveProcesses(); process.exit(0); });
  }

  await new Promise(() => {});
}
