import "./agent.css";

const repo = "nebius/token-factory-cookbook";
const folder = "evaluations/benchmark-vision-models";
export const recipe = `https://github.com/${repo}/tree/main/${folder}`;
const guide = `https://raw.githubusercontent.com/${repo}/main/${folder}/AGENTS.md`;
const task = {
  custom: "Help me compare models on Nebius Token Factory for my task. Ask what a correct result looks like and what examples I have.",
  study: "Help me repeat the 65-page ParseBench 2 study on Nebius Token Factory. Start with one page and check the score before scaling up.",
};

export function agentBox(icon) {
  return `<div role="region" class="agent-box" aria-labelledby="agent-heading">
    <h1 id="agent-heading">Run your own benchmark</h1>
    <p>Follow the <a href="${recipe}" target="_blank" rel="noopener noreferrer">Token Factory cookbook</a> or paste a prompt below into your coding agent. For a smaller comparison, <a href="#benchmark">run your PDFs here →</a></p>
    <div class="agent-panel">
      <div class="agent-actions">
        <div role="group" aria-label="Benchmark to run">
          <button type="button" data-plan="custom" aria-pressed="true">My own task</button>
          <button type="button" data-plan="study" aria-pressed="false">This 65-page study</button>
        </div>
        <button type="button" id="agent-copy" class="black"><span>${icon("copy")}</span>Copy prompt</button>
      </div>
      <div id="agent-text" aria-live="polite" tabindex="0"></div>
    </div>
    <div class="agent-note"><span>Keep your API key in your local environment.</span>
      <a href="https://github.com/${repo}/blob/main/${folder}/AGENTS.md" target="_blank" rel="noopener noreferrer">View AGENTS.md on GitHub ${icon("arrow-up-right")}</a>
    </div>
  </div>`;
}

export function connectAgentBox(container, models, toast) {
  const text = container.querySelector("#agent-text");
  const copy = container.querySelector("#agent-copy");
  const choices = container.querySelectorAll("[data-plan]");
  function choose(plan) {
    choices.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.plan === plan)));
    const picks = models.length ? "\n\nCheck availability for " + models.join(", ") : "";
    text.textContent = task[plan] + " Check my setup, estimate the cost and ask before running anything billable." +
      picks + `\n\nWork from ${folder}/ in ${repo}. Follow the instructions in\n` + guide;
  }
  choices.forEach(b => b.onclick = () => choose(b.dataset.plan));
  choose("custom");
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text.textContent);
      toast("Prompt copied");
    } catch {
      // A local file or a browser policy can disable clipboard access.
      text.focus();
      const selection = window.getSelection();
      selection.selectAllChildren(text);
      toast("Prompt selected. Use Copy on your device.");
    }
  };
}
