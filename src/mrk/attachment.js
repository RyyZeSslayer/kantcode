// Re-encode photographs to omit embedded location, device and author metadata.
export async function attachment(file) {
  if (
    file.size > 2_000_000 ||
    !["image/png", "image/jpeg", "application/pdf"].includes(file.type)
  )
    throw Error("Допустимы PNG, JPEG и PDF до 2 МБ.");
  let blob = file;
  if (file.type.startsWith("image/")) {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const scale = Math.min(
        1,
        1800 / Math.max(image.naturalWidth, image.naturalHeight),
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas
        .getContext("2d")
        .drawImage(image, 0, 0, canvas.width, canvas.height);
      blob = await new Promise((ok, no) =>
        canvas.toBlob(
          (b) => (b ? ok(b) : no(Error("Не удалось подготовить фото."))),
          file.type,
          0.88,
        ),
      );
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (blob.size > 2_000_000)
    throw Error("После обработки файл превышает 2 МБ. Уменьшите изображение.");
  const data = await new Promise((ok, no) => {
    const reader = new FileReader();
    reader.onload = () => ok(reader.result.split(",")[1]);
    reader.onerror = () => no(Error("Не удалось прочитать файл."));
    reader.readAsDataURL(blob);
  });
  return { name: file.name, type: blob.type, data };
}
