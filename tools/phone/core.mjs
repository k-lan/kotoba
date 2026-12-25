import { build } from "esbuild";
import { readFileSync } from "node:fs";
import ts from "typescript";

const entry = "src/phone/core.ts";

export async function coreScript() {
  const { outputFiles: [file] } = await build({
    entryPoints: [entry], bundle: true, minify: true, target: "es2022", format: "iife", globalName: "core", platform: "neutral", mainFields: ["module", "main"], write: false,
  });
  return file.text;
}

export function coreBridge() {
  const { options } = ts.parseJsonConfigFileContent(ts.readConfigFile("tsconfig.json", ts.sys.readFile).config, ts.sys, ".");
  const program = ts.createProgram([entry], options);
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry);
  const declared = new Map();
  const { Undefined, Null, String: Text, Number: Numeric, BooleanLike, StringLiteral } = ts.TypeFlags;

  function named(type, hint) {
    return (type.aliasSymbol ?? (type.symbol?.name.startsWith("__") ? undefined : type.symbol))?.name ?? hint;
  }
  function swift(type, hint) {
    const parts = type.isUnion() ? type.types : [type];
    const kept = parts.filter(part => !(part.flags & (Undefined | Null)));
    return kinds(kept, type, hint) + (kept.length < parts.length ? "?" : "");
  }
  function kinds(parts, whole, hint) {
    const [type] = parts;
    if (parts.every(part => part.flags & BooleanLike)) return "Bool";
    if (parts.length > 1 && parts.every(part => part.flags & StringLiteral)) {
      const name = named(whole, hint);
      declared.set(name, `enum ${name}: String, Codable, Equatable, Sendable {\n${parts.map(part => `  case ${part.value}\n`).join("")}}`);
      return name;
    }
    if (parts.length > 1) throw new Error("No Swift type for " + checker.typeToString(whole));
    if (type.flags & Text) return "String";
    if (type.flags & Numeric) return "Double";
    if (checker.isArrayType(type)) return `[${swift(checker.getTypeArguments(type)[0], hint)}]`;
    const fields = type.getProperties();
    if (!fields.length) throw new Error("No Swift type for " + checker.typeToString(type));
    const name = named(type, hint);
    if (!declared.has(name)) {
      declared.set(name, "");
      declared.set(name, `struct ${name}: Codable, Equatable, Sendable {\n${fields.map(field => {
        const value = swift(checker.getTypeOfSymbol(field), field.name[0].toUpperCase() + field.name.slice(1));
        return `  let ${field.name}: ${value}\n`;
      }).join("")}}`);
    }
    return name;
  }

  const methods = checker.getExportsOfModule(checker.getSymbolAtLocation(source)).flatMap(symbol => {
    const [signature] = checker.getTypeOfSymbol(symbol).getCallSignatures();
    if (!signature) return [];
    const parameters = signature.getParameters().map(parameter => [parameter.name, swift(checker.getTypeOfSymbol(parameter), parameter.name)]);
    const result = signature.getReturnType();
    const returns = !(result.flags & ts.TypeFlags.Void);
    return `  func ${symbol.name}(${parameters.map(([name, type]) => `_ ${name}: ${type}`).join(", ")}) throws${returns ? " -> " + swift(result, "Result") : ""} {\n`
      + `    ${returns ? "try decode(" : "_ = "}try call("${symbol.name}", [${parameters.map(([name]) => `try encode(${name})`).join(", ")}])${returns ? ")" : ""}\n  }\n`;
  });
  return "import Foundation\n\n" + [...declared.values()].join("\n\n") + "\n\n@MainActor extension Core {\n" + methods.join("\n") + "}\n";
}

export function palette() {
  const colors = [...readFileSync("src/style.css", "utf8").matchAll(/--([\w-]+): light-dark\(#([0-9a-f]{6}), #([0-9a-f]{6})\);/g)];
  if (!colors.length) throw new Error("No colors found in src/style.css");
  const name = text => text.replace(/-(\w)/g, (_, letter) => letter.toUpperCase());
  return "import SwiftUI\n\nextension Color {\n" + colors.map(([, key, light, dark]) =>
    `  static let ${name(key)} = Color(light: 0x${light}, dark: 0x${dark})\n`).join("") + "}\n";
}
