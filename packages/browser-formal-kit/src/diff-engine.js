export function computeLineDiff(beforeText, afterText) {
  const left = String(beforeText || "").split(/\r?\n/);
  const right = String(afterText || "").split(/\r?\n/);
  const n = left.length;
  const m = right.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));

  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (left[i] === right[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const hunks = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (left[i] === right[j]) {
      hunks.push({ type: "context", lineLeft: i + 1, lineRight: j + 1, text: left[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      hunks.push({ type: "remove", lineLeft: i + 1, lineRight: null, text: left[i] });
      i += 1;
    } else {
      hunks.push({ type: "add", lineLeft: null, lineRight: j + 1, text: right[j] });
      j += 1;
    }
  }
  while (i < n) {
    hunks.push({ type: "remove", lineLeft: i + 1, lineRight: null, text: left[i] });
    i += 1;
  }
  while (j < m) {
    hunks.push({ type: "add", lineLeft: null, lineRight: j + 1, text: right[j] });
    j += 1;
  }
  return hunks;
}

export function formatUnifiedDiff(beforeText, afterText, fileName = "design.v") {
  const ops = computeLineDiff(beforeText, afterText);
  const changed = ops.some((op) => op.type !== "context");
  if (!changed) {
    return `--- a/${fileName}\n+++ b/${fileName}\n(no changes)`;
  }
  const lines = [`--- a/${fileName}`, `+++ b/${fileName}`];
  for (const op of ops) {
    const prefix = op.type === "add" ? "+" : op.type === "remove" ? "-" : " ";
    lines.push(`${prefix}${op.text}`);
  }
  return lines.join("\n");
}
