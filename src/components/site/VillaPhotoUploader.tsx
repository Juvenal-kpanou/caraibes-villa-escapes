import { useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

export type VillaPhotoUploaderProps = {
  images: string[];
  onChange: (images: string[]) => void;
};

const MAX_IMAGE_SIDE = 1600;
const SKIP_REPROCESS_MAX_BYTES = 300 * 1024;
const OUTPUT_QUALITY = 0.82;
const UNSUPPORTED_IMAGE_MESSAGE =
  "Format d'image non pris en charge. Utilisez une photo JPG ou PNG.";
const DATA_URL_REJECTED_MESSAGE =
  "Les images encodées (data:) ne sont pas acceptées. Utilisez le bouton Ajouter des photos.";

type DecodedImage = {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, targetWidth: number, targetHeight: number) => void;
  cleanup: () => void;
};

async function decodeImageFile(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          width: bitmap.width,
          height: bitmap.height,
          draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
          cleanup: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Repli sur HTMLImageElement si createImageBitmap ou imageOrientation échoue
    }
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (w <= 0 || h <= 0) {
        URL.revokeObjectURL(url);
        reject(new Error(UNSUPPORTED_IMAGE_MESSAGE));
        return;
      }
      resolve({
        width: w,
        height: h,
        draw: (ctx, targetW, targetH) => ctx.drawImage(img, 0, 0, targetW, targetH),
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(UNSUPPORTED_IMAGE_MESSAGE));
    };
    img.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

async function compressImageFile(file: File): Promise<File> {
  let decoded: DecodedImage;
  try {
    decoded = await decodeImageFile(file);
  } catch {
    throw new Error(UNSUPPORTED_IMAGE_MESSAGE);
  }

  try {
    const longestSide = Math.max(decoded.width, decoded.height);

    // Déjà petite (moins de 300 Ko et 1600 px maximum) : ne pas retraiter
    if (file.size < SKIP_REPROCESS_MAX_BYTES && longestSide <= MAX_IMAGE_SIDE) {
      return file;
    }

    let targetWidth = decoded.width;
    let targetHeight = decoded.height;
    if (longestSide > MAX_IMAGE_SIDE) {
      const ratio = MAX_IMAGE_SIDE / longestSide;
      targetWidth = Math.max(1, Math.round(decoded.width * ratio));
      targetHeight = Math.max(1, Math.round(decoded.height * ratio));
    }

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error(UNSUPPORTED_IMAGE_MESSAGE);
    }

    decoded.draw(ctx, targetWidth, targetHeight);

    const webpBlob = await canvasToBlob(canvas, "image/webp", OUTPUT_QUALITY);
    let outputBlob: Blob | null =
      webpBlob && webpBlob.type === "image/webp" ? webpBlob : null;

    if (!outputBlob) {
      const jpegBlob = await canvasToBlob(canvas, "image/jpeg", OUTPUT_QUALITY);
      if (jpegBlob && jpegBlob.type === "image/jpeg") {
        outputBlob = jpegBlob;
      }
    }

    if (!outputBlob) {
      throw new Error(UNSUPPORTED_IMAGE_MESSAGE);
    }

    const ext = outputBlob.type === "image/webp" ? "webp" : "jpg";
    const baseName = file.name.replace(/\.[^.]+$/, "") || "photo";
    return new File([outputBlob], `${baseName}.${ext}`, { type: outputBlob.type });
  } finally {
    decoded.cleanup();
  }
}

export function VillaPhotoUploader({ images, onChange }: VillaPhotoUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [showManualTextarea, setShowManualTextarea] = useState(false);
  const [manualDataWarning, setManualDataWarning] = useState(false);
  const legacyDataImagesCount = images.filter((url) =>
    url.trim().toLowerCase().startsWith("data:"),
  ).length;

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;

    setUploading(true);
    setProgress({ current: 0, total: files.length });

    const newUrls: string[] = [];

    let currentIndex = 0;
    for (const file of files) {
      currentIndex += 1;
      setProgress({ current: currentIndex, total: files.length });

      try {
        const preparedFile = await compressImageFile(file);
        const ext = preparedFile.name.split(".").pop() || "jpg";
        const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const filePath = `villas/${fileName}`;

        const uploadOptions = preparedFile.type
          ? { cacheControl: "3600", upsert: true, contentType: preparedFile.type }
          : { cacheControl: "3600", upsert: true };

        // Envoi obligatoire vers Supabase Storage (bucket "villa-images")
        const { data, error } = await supabase.storage
          .from("villa-images")
          .upload(filePath, preparedFile, uploadOptions);

        if (error || !data) {
          console.error("Erreur d'upload vers Supabase Storage:", error);
          toast.error(
            `Impossible d'enregistrer la photo ${file.name}. Vérifiez votre connexion et réessayez.`,
          );
          continue;
        }

        const { data: pubData } = supabase.storage.from("villa-images").getPublicUrl(filePath);
        if (!pubData?.publicUrl) {
          console.error("URL publique introuvable après upload Supabase Storage:", filePath);
          toast.error(
            `Impossible d'enregistrer la photo ${file.name}. Vérifiez votre connexion et réessayez.`,
          );
          continue;
        }

        newUrls.push(pubData.publicUrl);
      } catch (err) {
        console.error("Erreur lors de l'upload du fichier:", err);
        const message =
          err instanceof Error && err.message === UNSUPPORTED_IMAGE_MESSAGE
            ? UNSUPPORTED_IMAGE_MESSAGE
            : `Impossible d'enregistrer la photo ${file.name}. Vérifiez votre connexion et réessayez.`;
        toast.error(message);
      }
    }

    setUploading(false);
    setProgress(null);
    if (e.target) e.target.value = "";

    if (newUrls.length > 0) {
      onChange([...images, ...newUrls]);
      toast.success(`${newUrls.length} photo(s) ajoutée(s) !`);
    }
  }

  function removeImage(index: number) {
    const updated = images.filter((_, i) => i !== index);
    onChange(updated);
    toast.info("Photo retirée de la sélection");
  }

  function makeCover(index: number) {
    if (index <= 0) return;
    const updated = [...images];
    const [selected] = updated.splice(index, 1);
    if (selected) {
      updated.unshift(selected);
      onChange(updated);
      toast.success("Photo définie comme image de couverture !");
    }
  }

  const field = "w-full rounded-2xl border border-border bg-background px-4 py-3 text-sm";

  return (
    <div className="space-y-4 rounded-3xl border border-border bg-secondary/20 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base text-foreground">Photos de la villa</h3>
          <p className="text-xs text-muted-foreground">
            Sélectionnez une ou plusieurs photos depuis votre galerie photo (mobile ou ordinateur).
          </p>
        </div>
        <div className="flex flex-col items-start gap-1.5 sm:items-end">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="gradient-lagoon rounded-full px-5 py-2.5 text-xs font-semibold text-primary-foreground shadow-soft transition-all duration-300 hover:brightness-110 disabled:opacity-50"
            >
              <i className="fa-solid fa-camera mr-2" aria-hidden="true" />
              {uploading ? "Envoi en cours..." : "Ajouter des photos"}
            </button>
            <button
              type="button"
              onClick={() => setShowManualTextarea(!showManualTextarea)}
              className="rounded-full border border-border bg-background px-4 py-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <i className="fa-solid fa-link mr-1.5" aria-hidden="true" />
              {showManualTextarea ? "Masquer les URL" : "URL manuels"}
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            Les photos sont réduites automatiquement (1600 px maximum) pour que le site reste rapide.
          </p>
        </div>
      </div>

      {/* Input de fichier masqué avec accept="image/*" et multiple pour ouvrir la galerie photo */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleFileSelect}
      />

      {/* Zone d'upload / Barre de chargement */}
      {uploading && (
        <div className="flex items-center gap-3 rounded-2xl border border-primary/30 bg-primary/10 p-4 text-sm font-semibold text-primary animate-pulse">
          <i className="fa-solid fa-spinner fa-spin text-xl" aria-hidden="true" />
          <div className="flex-1">
            <p>
              Upload des photos en cours ({progress?.current} / {progress?.total})...
            </p>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-primary/20">
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{
                  width: `${((progress?.current ?? 0) / (progress?.total ?? 1)) * 100}%`,
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Zone d'aperçu des miniatures avec boutons d'action */}
      {images.length > 0 ? (
        <div className="space-y-2">
          {legacyDataImagesCount > 0 && (
            <p className="rounded-2xl border border-amber-400/50 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-300">
              <i className="fa-solid fa-triangle-exclamation mr-1.5" aria-hidden="true" />
              {legacyDataImagesCount} photo(s) sont dans un ancien format trop lourd. Supprimez-les puis ajoutez-les de nouveau avec le bouton Ajouter des photos.
            </p>
          )}
          <p className="text-xs font-medium text-muted-foreground">
            {images.length} photo{images.length > 1 ? "s" : ""} sélectionnée
            {images.length > 1 ? "s" : ""} (la 1ère photo sera la photo de couverture) :
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {images.map((url, index) => (
              <div
                key={`${url.slice(0, 30)}-${index}`}
                className="group relative aspect-square overflow-hidden rounded-2xl border border-border bg-muted shadow-soft transition-all duration-200 hover:border-primary/50"
              >
                <img
                  src={url}
                  alt={`Photo ${index + 1}`}
                  loading="lazy"
                  decoding="async"
                  className="size-full object-cover"
                />

                {index === 0 && (
                  <span className="absolute left-2 top-2 rounded-full bg-primary px-2.5 py-0.5 text-[10px] font-semibold text-primary-foreground shadow">
                    Couverture
                  </span>
                )}

                {/* Overlays d'action sur survol / clic mobile */}
                <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/50 opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus-within:opacity-100">
                  {index > 0 && (
                    <button
                      type="button"
                      title="Définir comme photo de couverture"
                      onClick={() => makeCover(index)}
                      className="rounded-full bg-white/90 p-2 text-xs text-foreground transition-transform hover:scale-110 hover:bg-white"
                    >
                      <i className="fa-solid fa-star text-amber-500" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    title="Retirer cette photo"
                    onClick={() => removeImage(index)}
                    className="rounded-full bg-destructive p-2 text-xs text-destructive-foreground transition-transform hover:scale-110"
                  >
                    <i className="fa-solid fa-trash" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div
          onClick={() => fileInputRef.current?.click()}
          className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-background p-8 text-center transition-colors hover:border-primary hover:bg-secondary/40"
        >
          <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <i className="fa-solid fa-cloud-arrow-up text-xl" aria-hidden="true" />
          </div>
          <p className="mt-3 font-semibold text-sm">Cliquez ici pour ouvrir votre galerie photo</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Sélectionnez une ou plusieurs images (JPG, PNG, WebP)
          </p>
        </div>
      )}

      {/* Zone de texte manuelle optionnelle */}
      {showManualTextarea && (
        <div className="space-y-1.5 pt-2">
          <label className="text-xs text-muted-foreground">
            Saisie/Edition manuelle des URL (une URL par ligne) :
          </label>
          <textarea
            className={`${field} min-h-24 font-mono text-xs`}
            placeholder="https://images.unsplash.com/..."
            value={images.join("\n")}
            onChange={(e) => {
              const lines = e.target.value
                .split("\n")
                .map((s) => s.trim())
                .filter(Boolean);
              const hasDataUrl = lines.some((line) => line.toLowerCase().startsWith("data:"));
              const filteredLines = lines.filter(
                (line) => !line.toLowerCase().startsWith("data:"),
              );
              setManualDataWarning(hasDataUrl);
              if (hasDataUrl) {
                toast.error(DATA_URL_REJECTED_MESSAGE);
              }
              onChange(filteredLines);
            }}
          />
          {manualDataWarning && (
            <p className="text-xs font-medium text-destructive">{DATA_URL_REJECTED_MESSAGE}</p>
          )}
        </div>
      )}
    </div>
  );
}
