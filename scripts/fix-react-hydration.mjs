// Next 15 bundles a React that hydrates incorrectly when an element waits for its content (React
// error 418, at random on every page): the element is then looked for inside itself. This is the
// fix of the React bundled with Next 16. Delete this script when upgrading to Next 16.
import { readFile, rm, writeFile } from "node:fs/promises";

const file = "node_modules/next/dist/compiled/react-dom/cjs/react-dom-client.production.js";
const before = `    case 5:
      resetHooksOnUnwind(next);
    default:
      unwindInterruptedWork(current, next),`;
const fix = `      var fiber = next;
      fiber === hydrationParentFiber &&
        (isHydrating
          ? (popToNextHostParent(fiber),
            5 === fiber.tag &&
              null != fiber.stateNode &&
              (nextHydratableInstance = fiber.stateNode))
          : (popToNextHostParent(fiber), (isHydrating = !0)));
`;
const after = before.replace("    default:\n", () => fix + "    default:\n");

const source = await readFile(file, "utf8");
if (source.includes(fix)) console.log("React hydration fix already in place.");
else if (source.split(before).length === 2) {
  await writeFile(file, source.replace(before, () => after));
  // Webpack trusts package versions, so it would keep the previous file.
  await rm(".next/cache/webpack/client-production", { recursive: true, force: true });
  console.log("React hydration fix applied.");
} else console.warn("React hydration fix not applied: Next has changed. See scripts/fix-react-hydration.mjs.");
