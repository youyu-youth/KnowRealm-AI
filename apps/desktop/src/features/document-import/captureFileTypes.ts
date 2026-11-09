export const captureFileAccept = ".txt,.md,.pdf,.docx,.mp3,.aac,.wav,.m4a";
const extensions = new Set(captureFileAccept.split(","));

export const fileExtension = (name: string) =>
  name.slice(name.lastIndexOf(".")).toLowerCase();

export const isCaptureFile = (file: File) =>
  extensions.has(fileExtension(file.name));
