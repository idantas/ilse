/**
 * The team's skill for applying its design system (a Claude Code skill: `SKILL.md`),
 * picked by the designer in Settings. Every note then tells the agent to use it.
 *
 * Only skills already on disk: the project's `.claude/skills` and the user's
 * `~/.claude/skills`. The choice is Ilse's answer, kept out of the project
 * (`.git/ilse/state.json`, see project-rc) — rule 4.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readProjectRc, updateProjectRc } from './project-rc.js';

export interface SkillInfo {
  name: string;
  scope: 'project' | 'user';
  /** As the agent should read it: relative to the project, or under `~` */
  path: string;
  description?: string;
}

/** `name` and `description` from a SKILL.md's frontmatter (one-line values) */
export function skillFrontmatter(text: string): { name?: string; description?: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const field = (key: string) => {
    const line = new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(m[1])?.[1]?.trim();
    return line ? line.replace(/^["']|["']$/g, '') : undefined;
  };
  return { name: field('name'), description: field('description') };
}

function scan(dir: string, scope: SkillInfo['scope'], shown: (folder: string) => string): SkillInfo[] {
  let folders: string[];
  try { folders = readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory() || d.isSymbolicLink()).map(d => d.name); } catch { return []; }
  const out: SkillInfo[] = [];
  for (const folder of folders.sort()) {
    const file = join(dir, folder, 'SKILL.md');
    if (!existsSync(file)) continue;
    let fm: ReturnType<typeof skillFrontmatter> = {};
    try { fm = skillFrontmatter(readFileSync(file, 'utf8')); } catch { /* unreadable: the folder name still works */ }
    out.push({ name: fm.name || folder, scope, path: shown(folder), description: fm.description?.slice(0, 200) });
  }
  return out;
}

/** The skills the agent can see here: the project's first, then the user's */
export function listSkills(cwd: string, home = homedir()): SkillInfo[] {
  const project = scan(join(cwd, '.claude', 'skills'), 'project', f => `.claude/skills/${f}/SKILL.md`);
  const user = scan(join(home, '.claude', 'skills'), 'user', f => `~/.claude/skills/${f}/SKILL.md`);
  return [...project, ...user.filter(u => !project.some(p => p.name === u.name))];
}

/** The chosen skill, if it's still there (a deleted skill reads as none) */
export function designSkill(cwd: string, home = homedir()): SkillInfo | undefined {
  const name = readProjectRc(cwd).designSkill;
  if (typeof name !== 'string' || !name) return undefined;
  return listSkills(cwd, home).find(s => s.name === name);
}

/** null clears it */
export function saveDesignSkill(cwd: string, name: string | null): void {
  updateProjectRc(cwd, { designSkill: name ?? undefined });
}

/** The line every note carries, next to the design contract */
export function formatDesignSkill(skill: SkillInfo | undefined): string | undefined {
  if (!skill) return undefined;
  return `**Design skill:** use the \`${skill.name}\` skill (\`${skill.path}\`) — the team's rules for applying its design system; follow them over guesses. If you can't invoke skills, read that file.`;
}
