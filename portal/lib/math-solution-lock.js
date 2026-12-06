const crypto = require("node:crypto");

function solutionCipher(secret) {
  const key = crypto.createHmac("sha256", secret).update("kiddiegpt-math-solutions-v1").digest();
  return {
    seal(problem, owner) {
      const nonce = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
      cipher.setAAD(Buffer.from(owner));
      const encrypted = Buffer.concat([cipher.update(JSON.stringify(problem)), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString("base64url");
    },
    open(token, owner) {
      if (typeof token !== "string" || token.length > 200000) throw new Error("Invalid solution.");
      const data = Buffer.from(token, "base64url");
      const cipher = crypto.createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
      cipher.setAAD(Buffer.from(owner));
      cipher.setAuthTag(data.subarray(12, 28));
      return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString("utf8"));
    }
  };
}

function publicMathProblem(problem) {
  const { title, friendlyProblem, statement, equation, meta, tags, choices, help, diagram, figure } = problem;
  const hint = help && typeof help === "object" ? {
    concept: help.concept, formula: help.formula, plan: help.plan, tryNext: help.tryNext,
    lines: Array.isArray(help.lines) ? help.lines.map(line => ({ math: line?.math, why: line?.why })) : []
  } : undefined;
  const options = Array.isArray(choices) ? choices.map(choice => ({ label: choice?.label, expression: choice?.expression })) : undefined;
  return { title, friendlyProblem, statement, equation, meta, tags, choices: options, help: hint, diagram, figure };
}

module.exports = { solutionCipher, publicMathProblem };
