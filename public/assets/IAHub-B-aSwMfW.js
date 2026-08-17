const recover = () => {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("__chunk_recovery", String(Date.now()));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
};

recover();

export default function ChunkRecoveryFallback() {
  setTimeout(recover, 0);
  return null;
}