import type { Metadata } from "next";
import { JetBrains_Mono, Sarabun, Ubuntu } from "next/font/google";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/toaster";
import { cn } from "@/lib/utils";
import "@xyflow/react/dist/style.css";
import "./globals.css";

// English UI text: Ubuntu. Thai glyphs fall back to Sarabun per-character
// (and lead the stack entirely in Thai mode — see globals.css).
const ubuntu = Ubuntu({
  subsets: ["latin"],
  weight: ["300", "400", "500", "700"],
  variable: "--font-ubuntu",
  display: "swap",
});

const sarabun = Sarabun({
  subsets: ["thai", "latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-sarabun",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Backend Studio — Local-first SQLite & Mock API Workbench",
  description:
    "Design relational schemas, run real SQLite WASM, and test a stateful mock API with JWT, RBAC, ownership, validation, and hashing — entirely in your browser.",
  applicationName: "Backend Studio",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={cn(
          ubuntu.variable,
          sarabun.variable,
          jetbrainsMono.variable,
          "min-h-dvh bg-background font-sans text-foreground antialiased",
        )}
      >
        {/* Set the UI language before first paint: stored preference first,
            then Thai browser language or Asia/Bangkok timezone, else English. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              'try{var l=localStorage.getItem("backend-studio-lang");if(l!=="th"&&l!=="en"){l=((navigator.language||"").toLowerCase().indexOf("th")===0||Intl.DateTimeFormat().resolvedOptions().timeZone==="Asia/Bangkok")?"th":"en";}document.documentElement.dataset.lang=l;document.documentElement.lang=l;}catch(e){}',
          }}
        />
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem
          disableTransitionOnChange
        >
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
