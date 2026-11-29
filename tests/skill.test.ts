import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { getMasters } from '../src/personas.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SKILL_DIR = path.join(ROOT, 'skill', 'psych-masters-roundtable');

test('SKILL.md has valid YAML frontmatter, mentions all 5 masters, and includes HK 999 emergency number', () => {
  const skillMdPath = path.join(SKILL_DIR, 'SKILL.md');
  const content = fs.readFileSync(skillMdPath, 'utf8');

  assert.match(content, /^---\nname:\s*psych-masters-roundtable\n/m);
  assert.match(content, /description:/m);
  assert.ok(content.includes('999'), 'SKILL.md should include Hong Kong emergency number 999');
  assert.ok(fs.existsSync(path.join(SKILL_DIR, 'references', 'masters-profiles.md')));

  for (const master of getMasters()) {
    assert.ok(
      content.includes(master.shortName),
      `SKILL.md should mention master ${master.shortName}`,
    );
  }
});

test('install-skill.sh stages atomically, backs up existing installs, and skips self-overwrite', () => {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'psych-skill-test-'));
  const fakeGemini = path.join(tmpBase, 'gemini-skills');
  const fakeCodex = path.join(tmpBase, 'codex-skills');
  const installer = path.join(SKILL_DIR, 'scripts', 'install-skill.sh');

  try {
    // 1. Pre-create an existing skill dir to verify backup behavior
    const existingDir = path.join(fakeGemini, 'psych-masters-roundtable');
    fs.mkdirSync(existingDir, { recursive: true });
    fs.writeFileSync(path.join(existingDir, 'OLD_MARKER.txt'), 'old');

    execFileSync(
      'bash',
      [
        installer,
        '--gemini-dir',
        fakeGemini,
        '--codex-dir',
        fakeCodex,
        '--skip-registry-sync',
      ],
      { encoding: 'utf8' },
    );

    assert.ok(fs.existsSync(path.join(fakeGemini, 'psych-masters-roundtable', 'SKILL.md')));
    assert.ok(
      fs.existsSync(
        path.join(fakeGemini, 'psych-masters-roundtable', 'references', 'masters-profiles.md'),
      ),
    );
    assert.ok(fs.existsSync(path.join(fakeCodex, 'psych-masters-roundtable', 'SKILL.md')));

    const backupRoot = path.join(path.dirname(fakeGemini), '.skill-backups');
    const backupEntries = fs
      .readdirSync(backupRoot)
      .filter((name) => name.startsWith('psych-masters-roundtable.bak.'));
    assert.equal(backupEntries.length, 1);
    assert.ok(fs.existsSync(path.join(backupRoot, backupEntries[0]!, 'OLD_MARKER.txt')));
    // Ensure skills dir itself has no polluting .bak sibling
    assert.equal(
      fs.readdirSync(fakeGemini).some((name) => name.includes('.bak.')),
      false,
    );

    // 2. Running installed script targeting its own parent dir must skip cleanly without self-deletion
    const installedScript = path.join(
      fakeCodex,
      'psych-masters-roundtable',
      'scripts',
      'install-skill.sh',
    );
    const selfOut = execFileSync(
      'bash',
      [
        installedScript,
        '--gemini-dir',
        fakeCodex,
        '--codex-dir',
        fakeCodex,
        '--skip-registry-sync',
      ],
      { encoding: 'utf8' },
    );
    assert.ok(selfOut.includes('[skip]'));
    assert.ok(fs.existsSync(path.join(fakeCodex, 'psych-masters-roundtable', 'SKILL.md')));

    // 3. Simulated staging failure must leave existing installation intact
    const brokenSrcParent = path.join(tmpBase, 'broken-src', 'psych-masters-roundtable');
    fs.mkdirSync(path.join(brokenSrcParent, 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(brokenSrcParent, 'references'), { recursive: true });
    fs.writeFileSync(path.join(brokenSrcParent, 'SKILL.md'), '---\nname: psych-masters-roundtable\n---\n');
    fs.writeFileSync(path.join(brokenSrcParent, 'references', 'masters-profiles.md'), '# ref');
    // Make references unreadable during copy by replacing a file with a broken symlink or removing read perms on copy?
    // Even simpler: copy script and make a read-protected file inside references so cp -R fails cleanly
    fs.copyFileSync(installer, path.join(brokenSrcParent, 'scripts', 'install-skill.sh'));
    const unreadable = path.join(brokenSrcParent, 'references', 'locked.md');
    fs.writeFileSync(unreadable, 'secret');
    fs.chmodSync(unreadable, 0o000);

    try {
      let failed = false;
      try {
        execFileSync(
          'bash',
          [
            path.join(brokenSrcParent, 'scripts', 'install-skill.sh'),
            '--gemini-dir',
            fakeCodex,
            '--codex-dir',
            fakeCodex,
            '--skip-registry-sync',
          ],
          { encoding: 'utf8', stdio: 'pipe' },
        );
      } catch {
        failed = true;
      }
      assert.equal(failed, true);
      // Existing installation in fakeCodex must still be untouched and valid!
      const intactSkill = fs.readFileSync(
        path.join(fakeCodex, 'psych-masters-roundtable', 'SKILL.md'),
        'utf8',
      );
      assert.ok(intactSkill.includes('弗洛伊德'));
    } finally {
      fs.chmodSync(unreadable, 0o644);
    }
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});
