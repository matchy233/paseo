const numberPattern = "(?:0|[1-9][0-9]*)";
const corePattern = `(${numberPattern}\\.${numberPattern}\\.${numberPattern})`;
const rootVersionPattern = new RegExp(`^${corePattern}(?:-beta\\.${numberPattern})?$`);
const forkVersionPattern = new RegExp(`^${corePattern}-matchy\\.(${numberPattern})$`);

export function forkVersionCore(rootVersion) {
  const match = rootVersionPattern.exec(rootVersion);
  if (!match) {
    throw new Error(`Invalid root version "${rootVersion}". Expected X.Y.Z or X.Y.Z-beta.N.`);
  }
  return match[1];
}

export function parseForkVersion(version) {
  const match = forkVersionPattern.exec(version);
  return match ? { core: match[1], sequence: BigInt(match[2]) } : null;
}

export function nextForkVersion(rootVersion, existingTags) {
  const core = forkVersionCore(rootVersion);
  let highest = 0n;
  for (const tag of existingTags) {
    if (!tag.startsWith("v")) {
      continue;
    }
    const release = parseForkVersion(tag.slice(1));
    if (release?.core === core && release.sequence > highest) {
      highest = release.sequence;
    }
  }
  return `${core}-matchy.${highest + 1n}`;
}
