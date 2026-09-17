export default async function run(page, ui) {
  // Snapshot atual
  const s = await ui.snapshot();
  console.log("SNAPSHOT:", s);

  const emailRef = s.match(/@(e\d+)\s+textbox\s+"exemplo@nexus\.com"/)?.[1];
  const passRef = s.match(/@(e\d+)\s+textbox\s+"••••••••"/)?.[1];
  const btnRef = s.match(/@(e\d+)\s+button\s+"Acessar Plataforma"/)?.[1];

  if (emailRef) await ui.fill(`@${emailRef}`, 'admin@nexus.com');
  if (passRef) await ui.fill(`@${passRef}`, '123456');
  if (btnRef) await ui.click(`@${btnRef}`);

  await page.waitForTimeout(5000);

  return {
    url: page.url(),
    bodyText: await page.locator('body').innerText()
  };
}
