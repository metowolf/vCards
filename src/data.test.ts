import { expect, test } from "bun:test";
import { blockList } from "./const/block";
import { DATA_DIR, listYamlPaths, readVCardData } from "./core/data";
import { renderVCard } from "./core/vcard";
import { isPhoneEntry } from "./const/schema";

const yamlPaths = listYamlPaths();

/** 断言取值非空，并保留调用方的错误信息 */
const required = <T>(value: T | null | undefined, message: string): T => {
  if (value === null || value === undefined) {
    throw new Error(message);
  }
  return value;
};

const checkImage = async (filePath: string): Promise<void> => {
  const img = new Bun.Image(filePath);
  const { width, height, format } = await img.metadata();

  if (format !== "png") {
    throw new Error(`${filePath} 图片格式不合法`);
  }

  // 支持两种规格：200x200px/20KB 或 512x512px/50KB
  const is200 = width === 200 && height === 200;
  const is512 = width === 512 && height === 512;
  if (!is200 && !is512) {
    throw new Error(
      `${filePath} 图片尺寸不合法 ${width}x${height}，需要 200x200 或 512x512`,
    );
  }

  const sizeLimit = is512 ? 1024 * 50 : 1024 * 20;
  const { size } = await Bun.file(filePath).stat();
  if (size > sizeLimit) {
    throw new Error(
      `${filePath} 图片体积 ${(size / 1024).toFixed(1)} KB 超过限制`,
    );
  }
};

const checkVCard = async (filePath: string): Promise<void> => {
  const data = await readVCardData(filePath);

  for (const block of blockList) {
    if (block.organization === data.basic.organization) {
      throw new Error(
        `${filePath} 不收录 ${block.organization}，原因：${block.reason}`,
      );
    }
  }
};

test("Validation/no-duplicate-phones", async () => {
  const phoneMap = new Map<string, string>();
  const duplicates: string[] = [];

  for (const filePath of yamlPaths) {
    const data = await readVCardData(filePath);

    for (const phone of data.basic.cellPhone ?? []) {
      const normalized = String(
        isPhoneEntry(phone) ? phone.number : phone,
      ).replace(/\D/g, "");
      const seen = phoneMap.get(normalized);

      if (seen) {
        duplicates.push(`${normalized}: ${seen} 和 ${filePath}`);
      } else {
        phoneMap.set(normalized, filePath);
      }
    }
  }

  expect(duplicates).toEqual([]);
});

test("CardDAV/Grok Build retains the Cursor UID", async () => {
  const path = `${DATA_DIR}/AI/Cursor.yaml`;
  const standard = await renderVCard(path);
  const carddav = await renderVCard(path, {
    carddav: { revision: "2026-12-03T00:00:00.000Z" },
  });

  expect(standard).toMatch(/^ORG:Grok Build;*\r?$/m);
  expect(standard).not.toMatch(/^UID:/m);
  expect(carddav).toMatch(/^ORG:Grok Build;*\r?$/m);
  expect(carddav).toMatch(/^UID:Cursor\r?$/m);
});

for (const yamlPath of yamlPaths) {
  const segments = yamlPath.split("/");
  const type = required(segments[1], `数据路径不合法: ${yamlPath}`);
  const name = required(segments[2], `数据路径不合法: ${yamlPath}`).replace(
    /\.yaml$/,
    "",
  );

  test(`Image/${type}/${name}`, () =>
    checkImage(`${DATA_DIR}/${type}/${name}.png`));
  test(`vCard/${type}/${name}`, () => checkVCard(yamlPath));
}
