import { startAuthentication, startRegistration } from "@simplewebauthn/browser";

const button = document.querySelector("button");
const message = document.querySelector("p");
const candidate = location.hash.slice(1);
history.replaceState(null, "", location.pathname);

async function send(body: unknown) {
  const response = await fetch("/auth", {
    method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error("ログインできませんでした");
  return response;
}

const phone = location.pathname === "/phone";
if (button && message && (phone || location.pathname === "/desktop")) {
  const [port, state, challenge] = phone ? ["", ...candidate.split(".")] : candidate.split(".");
  if ((phone || (port && /^\d{4,5}$/.test(port) && +port >= 1024 && +port <= 65535)) &&
    state && /^[a-f0-9-]{36}$/.test(state) && challenge && /^[\w-]{43}$/.test(challenge)) {
    button.disabled = false;
    button.textContent = "復習アプリにログイン";
    message.textContent = "この" + (phone ? "iPhone" : "Mac") + "の復習アプリでログインを開始した場合のみ続けてください。";
    button.onclick = async () => {
      button.disabled = true;
      try {
        const response = await startAuthentication({
          optionsJSON: { challenge, rpId: location.hostname, userVerification: "required" },
        });
        const result = encodeURIComponent(JSON.stringify(response));
        location.replace(phone ? "fluffest://login/" + state + "?" + result : "http://127.0.0.1:" + port + "/" + state + "#" + result);
      } catch {
        message.textContent = "登録済みのパスキーでもう一度お試しください。";
        button.disabled = false;
      }
    };
  } else {
    button.hidden = true;
    message.textContent = "復習アプリからログインしてください。";
  }
} else if (button && message) {
  let invite = "";
  if (/^[a-f0-9]{64}$/.test(candidate)) {
    const valid = await send({ check: candidate }).then(() => true, () => false);
    if (valid) invite = candidate;
  }
  button.disabled = false;
  button.textContent = invite ? "パスキーを作成" : "パスキーでログイン";
  message.textContent = invite ? "信頼できる端末にパスキーを保存してください。" : "";
  button.onclick = async () => {
    button.disabled = true;
    try {
      const optionsJSON = await (await send({ invite })).json();
      const response = invite
        ? await startRegistration({ optionsJSON })
        : await startAuthentication({ optionsJSON });
      await send({ response });
      location.replace(location.pathname);
    } catch {
      message.textContent = invite
        ? "登録できませんでした。使用済みのリンクの場合はログインしてください。"
        : "登録済みのパスキーでもう一度お試しください。";
      button.disabled = false;
    }
  };
}
