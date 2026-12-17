"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PRODUCT_GALLERY_LIMIT } from "@/lib/product-import-shared";
import { useAdminLanguage } from "@/components/AdminLanguageProvider";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

type ExistingImage = {
  path: string;
  removed: boolean;
};

type PendingImage = {
  key: string;
  file: File;
  previewUrl: string;
};

type PrimarySelection =
  | { type: "existing"; value: string }
  | { type: "upload"; value: string }
  | { type: "none"; value: "" };

type AdminProductGalleryManagerProps = {
  currentImage: string;
  gallery: string[];
  isEdit: boolean;
};

function bytesLabel(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function updateInputFiles(input: HTMLInputElement | null, images: PendingImage[]) {
  if (!input) return;
  const transfer = new DataTransfer();
  for (const image of images) transfer.items.add(image.file);
  input.files = transfer.files;
}

export function AdminProductGalleryManager({ currentImage, gallery, isEdit }: AdminProductGalleryManagerProps) {
  const { t } = useAdminLanguage();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingImagesRef = useRef<PendingImage[]>([]);
  const [existingImages, setExistingImages] = useState<ExistingImage[]>(() => gallery.map((path) => ({ path, removed: false })));
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [primary, setPrimary] = useState<PrimarySelection>(
    currentImage ? { type: "existing", value: currentImage } : { type: "none", value: "" }
  );
  const [message, setMessage] = useState("");
  const [checking, setChecking] = useState(false);
  const checkingLabel = t("Verificando imagens…", "正在检查图片…");

  const activeExisting = existingImages.filter((image) => !image.removed);
  const activeCount = activeExisting.length + pendingImages.length;
  const remainingSlots = Math.max(0, PRODUCT_GALLERY_LIMIT - activeCount);
  const primaryUploadIndex = primary.type === "upload" ? pendingImages.findIndex((image) => image.key === primary.value) : -1;

  const removedImages = useMemo(() => existingImages.filter((image) => image.removed), [existingImages]);

  useEffect(
    () => () => {
      for (const image of pendingImagesRef.current) URL.revokeObjectURL(image.previewUrl);
    },
    []
  );

  function syncPendingImages(nextImages: PendingImage[]) {
    updateInputFiles(fileInputRef.current, nextImages);
    for (const image of pendingImagesRef.current) {
      if (!nextImages.some((nextImage) => nextImage.key === image.key)) URL.revokeObjectURL(image.previewUrl);
    }
    pendingImagesRef.current = nextImages;
    setPendingImages(nextImages);
  }

  async function onSelectFiles(input: HTMLInputElement) {
    setMessage("");
    const selected = Array.from(input.files ?? []);
    if (!selected.length) {
      updateInputFiles(input, pendingImages);
      return;
    }

    const errors: string[] = [];
    const accepted: { key: string; file: File }[] = [];
    const existingKeys = new Set(pendingImages.map((image) => image.key));
    // The native input temporarily holds only the latest selection. Block form
    // submission until it contains the complete, ordered list again.
    input.setCustomValidity(checkingLabel);
    setChecking(true);
    try {
      for (const file of selected) {
        if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
          errors.push(`${file.name}: ${t("use JPG, PNG ou WebP.", "请使用 JPG、PNG 或 WebP。")}`);
          continue;
        }
        if (file.size > MAX_IMAGE_BYTES) {
          errors.push(`${file.name}: ${t("máximo 5MB.", "最大 5MB。")}`);
          continue;
        }
        let key: string;
        try {
          const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
          key = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
        } catch {
          // Without Web Crypto, keep distinct slots and let the server deduplicate.
          key = `pending-${existingKeys.size}`;
          while (existingKeys.has(key)) key += "-";
        }
        if (fileInputRef.current !== input) return;
        if (existingKeys.has(key)) continue;
        if (accepted.length >= remainingSlots) {
          errors.push(t(`A galeria aceita no máximo ${PRODUCT_GALLERY_LIMIT} imagens.`, `商品图库最多支持 ${PRODUCT_GALLERY_LIMIT} 张图片。`));
          break;
        }
        existingKeys.add(key);
        accepted.push({ key, file });
      }

      const nextImages = [...pendingImages, ...accepted.map((image) => ({ ...image, previewUrl: URL.createObjectURL(image.file) }))];
      syncPendingImages(nextImages);
      if (primary.type === "none" && nextImages[0]) setPrimary({ type: "upload", value: nextImages[0].key });
      if (errors.length) setMessage(errors.join(" "));
    } finally {
      input.setCustomValidity("");
      setChecking(false);
    }
  }

  function removePending(key: string) {
    const nextImages = pendingImages.filter((image) => image.key !== key);
    syncPendingImages(nextImages);
    if (primary.type === "upload" && primary.value === key) {
      const fallback = activeExisting[0]?.path;
      setPrimary(fallback ? { type: "existing", value: fallback } : nextImages[0] ? { type: "upload", value: nextImages[0].key } : { type: "none", value: "" });
    }
  }

  function toggleExistingRemoved(path: string) {
    const willRemovePrimary = primary.type === "existing" && primary.value === path;
    setExistingImages((current) => current.map((image) => (image.path === path ? { ...image, removed: !image.removed } : image)));
    if (willRemovePrimary) {
      const fallbackExisting = activeExisting.find((image) => image.path !== path)?.path;
      setPrimary(fallbackExisting ? { type: "existing", value: fallbackExisting } : pendingImages[0] ? { type: "upload", value: pendingImages[0].key } : { type: "none", value: "" });
    }
  }

  return (
    <div className="product-gallery-manager">
      <div className="product-gallery-heading">
        <div>
          <strong>{t("Galeria do produto", "商品图库")}</strong>
          <small>{t("Escolha várias imagens e salve junto com os dados do produto.", "可选择多张图片，并与商品资料一起保存。")}</small>
        </div>
        <span>{activeCount}/{PRODUCT_GALLERY_LIMIT}</span>
      </div>

      {activeExisting.map((image) => (
        <input type="hidden" name="galleryExisting" value={image.path} key={`keep-${image.path}`} />
      ))}
      {removedImages.map((image) => (
        <input type="hidden" name="removeGalleryImage" value={image.path} key={`remove-${image.path}`} />
      ))}
      {primary.type === "existing" ? <input type="hidden" name="primaryImage" value={primary.value} /> : null}
      {primaryUploadIndex >= 0 ? <input type="hidden" name="primaryUploadIndex" value={String(primaryUploadIndex)} /> : null}
      {primary.type === "upload" && primaryUploadIndex === 0 ? <input type="hidden" name="firstUploadAsPrimary" value="on" /> : null}

      <div className="product-gallery-grid" inert={checking}>
        {existingImages.map((image) => (
          <div className={`product-gallery-slot ${image.removed ? "is-removed" : ""}`} key={image.path}>
            <img src={image.path} alt="" loading="lazy" />
            <label className="radio-label">
              <input
                name="primaryChoice"
                type="radio"
                checked={primary.type === "existing" && primary.value === image.path}
                disabled={image.removed}
                onChange={() => setPrimary({ type: "existing", value: image.path })}
              />
              {t("Principal", "设为主图")}
            </label>
            <label className="checkbox-label compact">
              <input checked={image.removed} type="checkbox" onChange={() => toggleExistingRemoved(image.path)} />
              {t("Remover", "移除")}
            </label>
            {image.removed ? <small className="product-gallery-warning">{t("Ao salvar, a foto sai desta galeria. O arquivo será mantido.", "保存后将从该图库移除，原文件保留。")}</small> : null}
          </div>
        ))}

        {pendingImages.map((image) => (
          <div className="product-gallery-slot pending" key={image.key}>
            <img src={image.previewUrl} alt="" />
            <label className="radio-label">
              <input
                name="primaryChoice"
                type="radio"
                checked={primary.type === "upload" && primary.value === image.key}
                onChange={() => setPrimary({ type: "upload", value: image.key })}
              />
              {t("Principal", "设为主图")}
            </label>
            <small>{image.file.name}</small>
            <small>{bytesLabel(image.file.size)}</small>
            <button className="button subtle compact-button" type="button" onClick={() => removePending(image.key)}>
              {t("Remover", "移除")}
            </button>
          </div>
        ))}

        {Array.from({ length: remainingSlots }).map((_, index) => (
          <div className="product-gallery-slot empty" key={`empty-${index}`}>
            <span>{t("Vazio", "空位")}</span>
          </div>
        ))}
      </div>

      <label className="product-upload-field" inert={checking}>
        {checking ? checkingLabel : t("Enviar novas imagens", "上传新图片")}
        <input
          ref={fileInputRef}
          name="galleryFiles"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          onChange={(event) => void onSelectFiles(event.currentTarget)}
        />
      </label>
      <p className="table-note">
        {t("As imagens escolhidas ainda não foram enviadas. Clique em", "所选图片尚未上传。请点击")} {isEdit ? t("Salvar ficha completa", "保存完整商品资料") : t("Criar produto", "创建商品")} {t("para salvar imagens e dados juntos.", "，同时保存图片和商品资料。")}
      </p>
      <p className="table-note">{t("JPG, PNG ou WebP. Máximo 5MB por imagem. Restam", "支持 JPG、PNG 或 WebP，每张最大 5MB。还剩")} {remainingSlots} {t("vaga(s).", "个空位。")}</p>
      {message ? <p className="form-error">{message}</p> : null}
    </div>
  );
}
