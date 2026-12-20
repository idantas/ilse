import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listSkills, designSkill, saveDesignSkill, formatDesignSkill, skillFrontmatter } from '../design-skill.js';

function skill(root: string, folder: string, body: string): void {
  mkdirSync(join(root, '.claude', 'skills', folder), { recursive: true });
  writeFileSync(join(root, '.claude', 'skills', folder, 'SKILL.md'), body);
}

function setup() {
  const cwd = mkdtempSync(join(tmpdir(), 'ilse-skill-'));
  const home = mkdtempSync(join(tmpdir(), 'ilse-home-'));
  execFileSync('git', ['init', '-q'], { cwd });
  return { cwd, home };
}

describe('design skill', () => {
  it('reads name and description from the frontmatter', () => {
    expect(skillFrontmatter('---\nname: ds-apply\ndescription: "Use when styling"\n---\n# x')).toEqual({ name: 'ds-apply', description: 'Use when styling' });
    expect(skillFrontmatter('# no frontmatter')).toEqual({});
  });

  it("lists the project's skills, then the user's, without repeating a name", () => {
    const { cwd, home } = setup();
    skill(cwd, 'ds', '---\nname: ds-aplicar\ndescription: Our DS\n---\n');
    skill(home, 'ds', '---\nname: ds-aplicar\n---\n');
    skill(home, 'other', 'no frontmatter');
    mkdirSync(join(cwd, '.claude', 'skills', 'empty'));
    expect(listSkills(cwd, home)).toEqual([
      { name: 'ds-aplicar', scope: 'project', path: '.claude/skills/ds/SKILL.md', description: 'Our DS' },
      { name: 'other', scope: 'user', path: '~/.claude/skills/other/SKILL.md', description: undefined },
    ]);
  });

  it("keeps the choice in Ilse's state, never in .ilserc.json (rule 4), and clears it", () => {
    const { cwd, home } = setup();
    skill(cwd, 'ds', '---\nname: ds-aplicar\n---\n');
    saveDesignSkill(cwd, 'ds-aplicar');
    expect(existsSync(join(cwd, '.ilserc.json'))).toBe(false);
    expect(JSON.parse(readFileSync(join(cwd, '.git', 'ilse', 'state.json'), 'utf8')).designSkill).toBe('ds-aplicar');
    expect(designSkill(cwd, home)?.path).toBe('.claude/skills/ds/SKILL.md');
    saveDesignSkill(cwd, null);
    expect(designSkill(cwd, home)).toBeUndefined();
  });

  it('a skill deleted after it was picked reads as none', () => {
    const { cwd, home } = setup();
    saveDesignSkill(cwd, 'gone');
    expect(designSkill(cwd, home)).toBeUndefined();
    expect(formatDesignSkill(undefined)).toBeUndefined();
  });

  it('the line names the skill and its file, for agents that only read files', () => {
    const line = formatDesignSkill({ name: 'ds-aplicar', scope: 'project', path: '.claude/skills/ds/SKILL.md' })!;
    expect(line).toContain('`ds-aplicar`');
    expect(line).toContain('.claude/skills/ds/SKILL.md');
  });
});
