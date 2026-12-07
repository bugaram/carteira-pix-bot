import { generateStyledPixQr } from "./pixQrStyled.js";

export async function qrDataURL(text: string): Promise<string> {
  const buffer = await generateStyledPixQr({ payload: text });
  return `data:image/png;base64,${buffer.toString("base64")}`;
}
