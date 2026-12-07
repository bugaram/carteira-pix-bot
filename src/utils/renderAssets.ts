import { GlobalFonts, loadImage, type Image } from "@napi-rs/canvas";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export const FONT_FAMILY = "Carteira Pix Inter";

const rootDirectory = path.resolve(__dirname, "../..");
const publicDirectory = path.join(rootDirectory, "public");
const fontFiles = ["Inter-Medium.ttf", "Inter-SemiBold.ttf", "Inter-Bold.ttf", "Inter-ExtraBold.ttf"];
let fontsPromise: Promise<void> | undefined;
let logoPromise: Promise<Image> | undefined;
let cachedLogoPath: string | undefined;

export function ensureFonts(): Promise<void> {
  fontsPromise ??= (async () => {
    const fonts = await Promise.all(fontFiles.map(async file => {
      const fontPath = path.join(publicDirectory, "fonts", file);
      try {
        return { fontPath, buffer: await readFile(fontPath) };
      } catch (cause) {
        throw new Error(`Fonte do recibo ausente ou ilegivel: ${fontPath}`, { cause });
      }
    }));
    const registered = [];
    try {
      for (const { fontPath, buffer } of fonts) {
        const key = GlobalFonts.register(buffer, FONT_FAMILY);
        if (!key) throw new Error(`Nao foi possivel registrar a fonte do recibo: ${fontPath}`);
        registered.push(key);
      }
      const styles = GlobalFonts.families.find(({ family }) => family === FONT_FAMILY)?.styles;
      if (![500, 600, 700, 800].every(weight => styles?.some(style => style.weight === weight && style.style === "normal"))) {
        throw new Error(`Os pesos 500, 600, 700 e 800 da fonte ${FONT_FAMILY} nao foram registrados`);
      }
    } catch (error) {
      for (const key of registered) GlobalFonts.remove(key);
      throw error;
    }
  })().catch(error => {
    fontsPromise = undefined;
    throw error;
  });
  return fontsPromise;
}

export function loadBrandLogo(pathOverride = "public/logo.png"): Promise<Image> {
  const logoPath = path.resolve(rootDirectory, pathOverride);
  if (logoPath === cachedLogoPath && logoPromise) return logoPromise;
  cachedLogoPath = logoPath;
  const loading = (async () => {
    try {
      const logo = await loadImage(await sharp(await readFile(logoPath)).png().toBuffer());
      if (!logo.width || !logo.height) throw new Error("Imagem sem dimensoes validas");
      return logo;
    } catch (cause) {
      throw new Error(`Logo PIX ausente ou invalida: ${logoPath}`, { cause });
    }
  })().catch(error => {
    if (logoPromise === loading) logoPromise = undefined;
    throw error;
  });
  logoPromise = loading;
  return loading;
}

export async function ensureRenderAssets(pathOverride?: string): Promise<{ logo: Image }> {
  const [, logo] = await Promise.all([ensureFonts(), loadBrandLogo(pathOverride)]);
  return { logo };
}
