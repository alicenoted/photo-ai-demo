import type { ReactNode } from "react";

function Icon({ size = 18, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="flex-none"
    >
      {children}
    </svg>
  );
}

type P = { size?: number };

export const CameraIcon = (p: P) => (
  <Icon {...p}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></Icon>
);
export const ImageIcon = (p: P) => (
  <Icon {...p}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 16l5-5 5 5 3-3 5 5" /><circle cx="16" cy="9" r="1.5" /></Icon>
);
export const FolderIcon = (p: P) => <Icon {...p}><path d="M3 6h6l2 2h10v11H3z" /></Icon>;
export const CheckIcon = (p: P) => <Icon {...p}><path d="M5 12l5 5 9-10" /></Icon>;
export const CloseIcon = (p: P) => <Icon {...p}><path d="M6 6l12 12M18 6L6 18" /></Icon>;
export const ZoomIcon = (p: P) => <Icon {...p}><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></Icon>;
export const CloudIcon = (p: P) => <Icon {...p}><path d="M7 18a4.5 4.5 0 010-9 6 6 0 0111.5 1.5A3.8 3.8 0 0118 18z" /></Icon>;
export const PrevIcon = (p: P) => <Icon {...p}><path d="M15 5l-7 7 7 7" /></Icon>;
export const NextIcon = (p: P) => <Icon {...p}><path d="M9 5l7 7-7 7" /></Icon>;
export const OutIcon = (p: P) => <Icon {...p}><path d="M8 16L17 7M9 7h8v8" /></Icon>;
export const CopyIcon = (p: P) => (
  <Icon {...p}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V4H4v12h4" /></Icon>
);
export const DownloadIcon = (p: P) => <Icon {...p}><path d="M12 4v11M7 11l5 5 5-5M4 20h16" /></Icon>;
export const GridIcon = (p: P) => <Icon {...p}><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" /></Icon>;
export const ListIcon = (p: P) => <Icon {...p}><path d="M4 5h5v5H4zM4 14h5v5H4zM13 7.5h7M13 16.5h7" /></Icon>;
