import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repository root, resolved from this file (tests/lib/version.mjs). */
export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Version declared in Stuffsus.Api.csproj, so tests survive version bumps. */
export function appVersion() {
    const csproj = readFileSync(
        join(repoRoot, 'backend', 'Stuffsus.Api', 'Stuffsus.Api.csproj'), 'utf8');
    const match = csproj.match(/<Version>([^<]+)<\/Version>/);
    if (!match) throw new Error('No <Version> element found in Stuffsus.Api.csproj');
    return match[1].trim();
}
