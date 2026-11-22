# Try a shared workflow

Use **Automation → Import → Choose workflow file** and select one of these files.

- **prompt-template.servusflow.json** needs only a project. It turns a supplied idea into an outline prompt and saves it as Markdown; it does not infer with a model. This is the quickest way to test import, project mapping and run history.
- **isolated-code.servusflow.json** needs a prepared Python workspace and its owning project. Enable assistant/workflow access in that workspace. Review the visible Python code, then run it to create `result.txt`. Importing the file performs no container execution.
- **writer-agent.servusflow.json** needs an installed chat model. Preparation installs an inactive writer agent and an inactive plain-language skill. Open **Automation → Agents**, configure/enable the imported agent, and assign/enable its skill in Extensions if desired. The agent's tool grants are empty. Then preview and run the graph.

These examples use recipient-selected resources instead of fake repository hashes or default paid API models. Export a graph using one of your installed, revision-pinned Hugging Face models to create a package that can prepare the same model on another machine. Read [the format and limitations](../../schemas/README.md) before distributing a package.
