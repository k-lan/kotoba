import { dirname, relative, resolve } from "node:path";
import ts from "typescript";

export function createChecker() {
  const dependencies = new Map([
    ["vite.config.mjs", ["@tailwindcss/vite", "@cloudflare/vite-plugin"]],
    ["src/youtube/overlay.tsx", ["react", "@tanstack/react-query"]],
    ["src/youtube/youtube.tsx", [ "react-dom/client", "@tanstack/react-query"]],
    ["src/features/desktop/update.tsx", ["react"]],
    ["src/features/desktop/bar.tsx", ["react", "@phosphor-icons/react"]],
    ["src/main.tsx", ["react", "react-dom/client", "@tanstack/react-query", "@tanstack/react-router"]],
    ["src/features/controls/home.tsx", ["react", "@phosphor-icons/react"]],
    ["src/features/controls/navigation.tsx", ["react", "@phosphor-icons/react", "@tanstack/react-router", "radix-ui"]],
    ["src/features/controls/celebration.tsx", ["radix-ui"]],
    ["src/features/vocabulary/loading.tsx", ["@phosphor-icons/react"]],
    ["src/features/study/generated.tsx", ["react", "@tanstack/react-query", "@phosphor-icons/react"]],
    ["src/features/study/deleted.tsx", ["react", "@tanstack/react-query"]],
    ["src/features/study/detail.tsx", ["react", "@tanstack/react-query"]],
    ["src/features/study/recent.tsx", ["react", "@tanstack/react-query", "@phosphor-icons/react"]],
    ["src/features/mining/sources.tsx", ["react", "@phosphor-icons/react"]],
    ["src/features/mining/opening.ts", ["react"]],
    ["src/features/controls/login.tsx", ["react"]],
    ["src/features/study/stats.tsx", ["react", "@tanstack/react-query"]],
    ["src/features/study/queries.ts", ["@tanstack/react-query"]],
    ["src/features/controls/menu.tsx", ["react", "@phosphor-icons/react"]],
    ["src/features/controls/lookup.tsx", ["react", "@phosphor-icons/react"]],
    ["src/features/flashcards/attempt.ts", ["react"]],
    ["src/features/flashcards/media.tsx", ["react", "@phosphor-icons/react"]],
    ["src/features/flashcards/review.tsx", ["react", "@phosphor-icons/react"]],
    ["src/features/flashcards/confirm.tsx", ["react", "radix-ui"]],
    ["src/features/vocabulary/lexicon.ts", ["@johnmorrisdotca/jisho/words", "@johnmorrisdotca/jisho/entries", "@johnmorrisdotca/jisho/examples"]],
    ["src/features/vocabulary/split.ts", ["@johnmorrisdotca/jisho/words"]],
    ["src/features/vocabulary/doubts.ts", ["@johnmorrisdotca/jisho/words"]],
    ["src/features/vocabulary/common.ts", ["@johnmorrisdotca/jisho/words"]],
    ["src/features/vocabulary/language.tsx", ["react"]],
    ["src/features/vocabulary/sections.tsx", ["react", "@tanstack/react-query"]],
    ["src/features/vocabulary/translator.tsx", ["@tanstack/react-query"]],
    ["src/features/vocabulary/expressions.tsx", ["react", "@tanstack/react-query", "@phosphor-icons/react"]],
    ["src/features/vocabulary/dictionary.tsx", ["react", "@tanstack/react-query", "@phosphor-icons/react"]],
    ["src/features/vocabulary/cards.tsx", ["react", "@tanstack/react-query", "@phosphor-icons/react"]],
    ["src/features/vocabulary/dictionary-entry.tsx", ["react", "@tanstack/react-query", "@phosphor-icons/react"]],
    ["src/features/vocabulary/activity.ts", ["react", "@tanstack/react-query"]],
    ["src/features/vocabulary/queries.ts", ["react", "@tanstack/react-query"]],
    ["src/features/vocabulary/data.ts", ["@tanstack/react-query"]],
    ["src/features/vocabulary/words.tsx", ["react","@tanstack/react-query","@phosphor-icons/react"]],
    ["src/features/vocabulary/explorer.tsx", ["react","@tanstack/react-query","@phosphor-icons/react"]],
    ["src/features/vocabulary/learning.ts", ["@tanstack/react-query"]],
    ["src/features/study/index.ts", ["react","@tanstack/react-query"]],
    ["src/words.tsx", ["react", "@tanstack/react-query"]],
    ["src/ui.tsx", ["react", "react-dom", "radix-ui", "@phosphor-icons/react", "clsx", "tailwind-merge"]],
    ["src/features/mining/mining.tsx", ["react"]],
    ["src/features/mining/captions.tsx", ["react"]],
    ["src/features/mining/cards.tsx", ["react", "@tanstack/react-query"]],
    ["src/features/mining/editor.tsx", ["react", "@tanstack/react-query"]],
    ["src/features/mining/player.tsx", ["react", "@tanstack/react-query"]],
    ["src/features/mining/split.ts", ["react", "@tanstack/react-query"]],
    ["src/features/mining/lookup.tsx", ["react", "@tanstack/react-query"]],
    ["worker/create.ts", ["../src/contracts.ts", "ts-fsrs", "./daily.ts", "./reply.ts"]],
    ["worker/preview.ts", ["../src/contracts.ts", "./reply.ts"]],
    ["worker/index.ts", ["../src/contracts.ts", "./preview.ts", "./keys.ts", "./daily.ts", "./deleted.ts", "./generated.ts", "./translate.ts", "./subtitles.ts", "./words.ts", "./expressions.ts", "./explorer.ts", "./create.ts", "./intelligence.ts", "./auth.ts", "./study.ts", "./phone.ts", "./suggestions.ts", "./reply.ts"]],
    ["worker/entry.ts", ["cloudflare:workers", "./suggestions.ts", "./index.ts", "./generated.ts", "./keys.ts", "./speak.ts", "./translate.ts"]],
    ["worker/expressions.ts", ["zod", "../src/contracts.ts", "./reply.ts", "./translate.ts"]],
    ["worker/suggestions.ts", ["zod", "../src/contracts.ts", "./reply.ts"]],
    ["src/features/suggestions/index.ts", ["@tanstack/react-query"]],
    ["src/features/suggestions/videos.tsx", ["react", "@tanstack/react-query", "@phosphor-icons/react"]],
    ["worker/speak.ts", ["zod"]],
    ["worker/subtitles.ts", ["zod", "./translate.ts", "./reply.ts"]],
    ["worker/words.ts", ["zod", "./reply.ts"]],
    ["worker/translate.ts", ["@ai-sdk/anthropic", "ai", "zod", "../src/contracts.ts", "./reply.ts"]],
    ["worker/auth.ts", ["@simplewebauthn/server", "./reply.ts"]],
    ["src/features/study/shared.ts", ["ts-fsrs"]],
    ["worker/phone.ts", ["zod", "../src/contracts.ts", "../src/features/study/shared.ts", "./daily.ts", "./deleted.ts", "./generated.ts", "./reply.ts", "./study.ts"]],
    ["worker/study.ts", ["ts-fsrs", "../src/contracts.ts", "../src/features/study/shared.ts", "./daily.ts", "./reply.ts"]],
    ["worker/intelligence.ts", ["zod", "../src/contracts.ts", "./daily.ts", "./reply.ts"]],
    ["worker/sentence.ts", ["ai", "zod", "../src/contracts.ts", "./translate.ts"]],
    ["worker/deleted.ts", ["../src/contracts.ts", "./reply.ts"]],
    ["worker/daily.ts", ["../src/features/study/shared.ts", "./order.ts"]],
    ["worker/order.ts", ["ai", "zod", "../src/contracts.ts", "./daily.ts", "./translate.ts"]],
    ["worker/generated.ts", ["../src/contracts.ts", "./daily.ts", "./order.ts", "./create.ts", "./explorer.ts", "./keys.ts", "./sentence.ts", "./speak.ts", "./translate.ts", "./reply.ts"]],
    ["worker/explorer.ts", ["../src/contracts.ts", "./daily.ts", "./study.ts", "./reply.ts"]],
    ["worker/login.ts", ["@simplewebauthn/browser"]],
  ]);
  const externalEffects = new Map([
    ["src/ui.tsx", ["listenForKeys"]],
    ["src/words.tsx", ["listenForSelection"]],
    ["src/main.tsx", ["watchReviewMotion", "listenForStudyChanges"]],
    ["src/features/flashcards/attempt.ts", ["autoplayCard"]],
    ["src/features/vocabulary/dictionary.tsx", ["prepareOfflineDictionary"]],
    ["src/features/flashcards/review.tsx", ["listenForOutsideSave"]],
    ["src/features/mining/cards.tsx", ["manageCapture"]],
    ["src/youtube/overlay.tsx", ["followCaptions", "syncNativeCaptions"]],
  ]);
  let overrides = 0;
  return function check(file, text) {
    const fail = (reason) => {
      throw new Error(file + " — " + reason);
    };
    if (/\.html$|\.css$/.test(file)) {
      if (file.endsWith(".html") ? text.includes("<!--") : text.includes("/*"))
        fail("No comments");
      return;
    }
    if (file.startsWith("src/") && !file.endsWith(".ts") && !file.endsWith(".tsx")) fail("TypeScript only");
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const seen = new Set();
    const effects = new Set(externalEffects.get(file));
    function inspect(node) {
      for (const scan of [
        ts.forEachLeadingCommentRange,
        ts.forEachTrailingCommentRange,
      ]) {
        scan(text, node.pos, (start, end) => {
          if (seen.has(start)) return;
          seen.add(start);
          if (
            !/^src\/features\/[^/]+\/external\//.test(file) ||
            !/^\/\/ @ts-expect-error external API .+/.test(
              text.slice(start, end),
            ) ||
            ++overrides > 1
          )
            fail("No comments");
        });
      }
      if (file.startsWith("src/") || file.startsWith("worker/")) {
        if (ts.isIdentifier(node) && node.text === "useEffect") {
          const parent = node.parent;
          if (ts.isImportSpecifier(parent)) {
            if (parent.propertyName || !externalEffects.has(file)) fail("No useEffect import here");
          } else {
            const callback = ts.isCallExpression(parent) && parent.expression === node && parent.arguments[0];
            if (!callback || !ts.isFunctionExpression(callback) || !effects.delete(callback.name?.text))
              fail("No useEffect outside approved external subscriptions and playback");
          }
        }
        if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression) && node.argumentExpression.text === "useEffect") fail("No useEffect");
        if (node.kind === ts.SyntaxKind.AnyKeyword) fail("No explicit any");
        if (ts.isNonNullExpression(node) || ts.isAsExpression(node) || ts.isTypeAssertionExpression(node))
          fail("No unchecked assertions");
        if (ts.isImportEqualsDeclaration(node) || (ts.isIdentifier(node) && node.text === "require"))
          fail("ES modules only");
        const spec = ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
          ? node.argument.literal
          : node.moduleSpecifier ??
          (node.expression?.kind === ts.SyntaxKind.ImportKeyword
            ? node.arguments[0]
            : undefined);
        if (spec) {
          if (!ts.isStringLiteral(spec)) fail("Literal imports only");
          const path = spec.text;
          if (path.startsWith(".") && !file.startsWith("worker/")) {
            const target = relative(resolve("src"), resolve(dirname(file), path)).replaceAll("\\", "/");
            const owner = file.split("/")[2];
            const entry = file === "src/main.tsx" || file.startsWith("src/youtube/");
            const shared = file.startsWith("src/phone/") && /^(?:phone\/[^/]+|features\/[^/]+\/shared)\.ts$/.test(target);
            const local = file.startsWith("src/youtube/") && target.startsWith("youtube/");
            const lookups = target === "lookup-queue.ts" && ["src/main.tsx", "src/features/vocabulary/activity.ts", "src/features/mining/dictionary.ts", "src/features/mining/time.ts"].includes(file);
            if (!lookups && !shared && target !== "contracts.ts" && target !== "ui.tsx" && target !== "words.tsx" && (
              file.startsWith("src/features/")
                ? !target.startsWith("features/" + owner + "/")
                : !local && !(entry && /^features\/[^/]+\/index\.ts$/.test(target))
            ))
              fail("Feature boundary " + path);
          } else {
            const dependency = /^@phosphor-icons\/react\/[A-Z]\w*$/.test(path) ? "@phosphor-icons/react" : path;
            if (!dependencies.get(file)?.includes(dependency)) fail("Unapproved dependency " + path);
          }
        }
      }
      for (const child of node.getChildren(source)) inspect(child);
    }
    inspect(source);
  };
}
