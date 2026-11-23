import { createHash } from "node:crypto";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const wasmSha256 = "ac3c6a43e6123ccc10124fa12933ee4eadf57c97e90118a0cefcb46ca8f7836a";
const sourceCommit = "92956d06cd6a423a7669e87a2401453d3edeade1";
const source = fileURLToPath(new URL("../../docs/licenses/runtime/minijinja-js-3.1.0/LICENSE", import.meta.url));

export async function installMinijinjaNotice({ componentDirectory, outputDirectory, artifact }) {
  const metadata = JSON.parse(await readFile(join(componentDirectory, "package.json"), "utf8"));
  const wasm = await readFile(join(componentDirectory, "dist/wasm/minijinja_js_bg.wasm"));
  const digest = createHash("sha256").update(wasm).digest("hex");
  if (
    metadata.name !== "minijinja-js" ||
    metadata.version !== "3.1.0" ||
    wasm.length !== 808230 ||
    digest !== wasmSha256
  )
    throw new Error("The MiniJinja notice requires the verified minijinja-js@3.1.0 WASM implementation.");
  const noticeFile = "licenses/runtime/minijinja-js-3.1.0/LICENSE";
  await mkdir(join(outputDirectory, "licenses/runtime/minijinja-js-3.1.0"), { recursive: true });
  await cp(source, join(outputDirectory, noticeFile));
  const indexFile = join(outputDirectory, "licenses/runtime-notices.json");
  const index = JSON.parse(await readFile(indexFile, "utf8"));
  const notice = {
    name: metadata.name,
    version: metadata.version,
    author: metadata.author,
    license: "Apache-2.0",
    sourceCommit,
    wasmSha256,
    noticeFile,
  };
  index.components = [...index.components.filter((component) => component.name !== metadata.name), notice];
  await writeFile(indexFile, `${JSON.stringify({ ...index, artifact }, null, 2)}\n`);
  return notice;
}
