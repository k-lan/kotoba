import { startAuthentication, startRegistration } from "@simplewebauthn/browser";

const button = document.querySelector("button");
const message = document.querySelector("p");
const candidate = location.hash.slice(1);
history.replaceState(null, "", "/");

async function send(body: unknown) {
  const response = await fetch("/auth", {
    method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error("Sign-in failed");
  return response;
}

if (button && message) {
  let invite = "";
  if (/^[a-f0-9]{64}$/.test(candidate)) {
    const valid = await send({ check: candidate }).then(() => true, () => false);
    if (valid) invite = candidate;
  }
  button.disabled = false;
  button.textContent = invite ? "Create passkey" : "Sign in with passkey";
  message.textContent = invite ? "Save your passkey on a device you trust." : "";
  button.onclick = async () => {
    button.disabled = true;
    try {
      const optionsJSON = await (await send({ invite })).json();
      const response = invite
        ? await startRegistration({ optionsJSON })
        : await startAuthentication({ optionsJSON });
      await send({ response });
      location.replace("/");
    } catch {
      message.textContent = invite
        ? "Setup failed. Retry or sign in if this link was already used."
        : "Couldn’t sign in. Use your registered passkey and try again.";
      button.disabled = false;
    }
  };
}
