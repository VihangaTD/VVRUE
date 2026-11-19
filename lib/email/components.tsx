import {
  Body,
  Button,
  Column,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Text,
} from "react-email";
import type { ReactNode } from "react";

import { BRAND } from "@/lib/brand";

/**
 * VVRUE email building blocks: cream paper, washed-black type, minimal rules.
 * Inline styles and table layout (via React Email) for broad client support;
 * a single fluid 560px column that reads well on phones.
 */

export const color = {
  cream: "#EDE5D6",
  paper: "#F6F1E8",
  ink: "#181817",
  muted: "#4A4C40",
  rule: "#CDBFA9",
  rust: "#A44C32",
  olive: "#5E624E",
} as const;

const display = "Impact, 'Arial Narrow Bold', 'Arial Narrow', Arial, sans-serif";
const body = "Arial, Helvetica, sans-serif";
const mono = "'Courier New', Courier, monospace";

export type EmailBrandProps = {
  storeName: string;
  legalName: string;
  supportEmail: string;
  siteUrl: string;
  socialLinks: Array<{ label: string; href: string }>;
  /** Absolute URL of a PNG logo for the header; the name is typeset when absent. */
  logo?: { url: string; width: number; height: number } | null;
};

export const SAMPLE_BRAND: EmailBrandProps = {
  storeName: BRAND.name,
  legalName: BRAND.legalName,
  supportEmail: "support@example.com",
  siteUrl: "https://www.example.com/",
  socialLinks: [{ label: "Instagram", href: "https://instagram.com/" }],
};

export function EmailShell({
  preview,
  brand,
  children,
  footerNote,
}: {
  preview: string;
  brand: EmailBrandProps;
  children: ReactNode;
  /** Why the reader got this email (e.g. "You're receiving this because you ordered…"). */
  footerNote?: string;
}) {
  return (
    <Html lang="en" dir="ltr">
      <Head>
        <meta name="color-scheme" content="light only" />
        <meta name="supported-color-schemes" content="light" />
      </Head>
      <Preview>{preview}</Preview>
      <Body style={{ margin: 0, padding: 0, backgroundColor: color.cream, color: color.ink }}>
        <Container
          style={{ width: "100%", maxWidth: "560px", margin: "0 auto", padding: "32px 12px" }}
        >
          <Section style={{ padding: "0 8px 20px" }}>
            <Link
              href={brand.siteUrl}
              style={{
                fontFamily: display,
                fontSize: "34px",
                lineHeight: "1",
                letterSpacing: "-1px",
                textTransform: "uppercase",
                color: color.ink,
                textDecoration: "none",
              }}
            >
              {brand.logo ? (
                <Img
                  src={brand.logo.url}
                  alt={brand.storeName}
                  // Shown at 34px tall; the width keeps the artwork's ratio.
                  height={34}
                  width={Math.round((brand.logo.width / brand.logo.height) * 34)}
                  style={{ display: "block", border: 0 }}
                />
              ) : (
                brand.storeName
              )}
            </Link>
          </Section>
          <Section
            style={{
              backgroundColor: color.paper,
              border: `1px solid ${color.rule}`,
              padding: "28px 24px",
            }}
          >
            {children}
          </Section>
          <Section style={{ padding: "20px 8px 0" }}>
            <Text style={{ ...small, margin: "0 0 8px" }}>
              Questions? Reply to this email or write to{" "}
              <Link href={`mailto:${brand.supportEmail}`} style={link}>
                {brand.supportEmail}
              </Link>
              .
            </Text>
            {brand.socialLinks.length ? (
              <Text style={{ ...small, margin: "0 0 8px" }}>
                {brand.socialLinks.map((social, index) => (
                  <span key={social.href}>
                    {index ? " · " : ""}
                    <Link href={social.href} style={link}>
                      {social.label}
                    </Link>
                  </span>
                ))}
              </Text>
            ) : null}
            {footerNote ? <Text style={{ ...small, margin: "0 0 8px" }}>{footerNote}</Text> : null}
            <Text style={{ ...small, margin: 0 }}>
              © {new Date().getFullYear()} {brand.legalName}
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

export const small = {
  fontFamily: body,
  fontSize: "12px",
  lineHeight: "18px",
  color: color.muted,
} as const;

export const link = { color: color.rust, textDecoration: "underline" } as const;

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <Text
      style={{
        fontFamily: mono,
        fontSize: "11px",
        letterSpacing: "2px",
        textTransform: "uppercase",
        color: color.olive,
        margin: "0 0 8px",
      }}
    >
      {children}
    </Text>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return (
    <Heading
      as="h1"
      style={{
        fontFamily: display,
        fontSize: "34px",
        lineHeight: "36px",
        fontWeight: 400,
        textTransform: "uppercase",
        color: color.ink,
        margin: "0 0 14px",
      }}
    >
      {children}
    </Heading>
  );
}

export function Subheading({ children }: { children: ReactNode }) {
  return (
    <Heading
      as="h2"
      style={{
        fontFamily: mono,
        fontSize: "12px",
        letterSpacing: "2px",
        textTransform: "uppercase",
        fontWeight: 700,
        color: color.ink,
        margin: "24px 0 10px",
      }}
    >
      {children}
    </Heading>
  );
}

export function Paragraph({ children }: { children: ReactNode }) {
  return (
    <Text
      style={{
        fontFamily: body,
        fontSize: "15px",
        lineHeight: "24px",
        color: color.ink,
        margin: "0 0 14px",
      }}
    >
      {children}
    </Text>
  );
}

/** A real link styled as a button: large tap target, high contrast, descriptive text. */
export function PrimaryButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Section style={{ margin: "8px 0 18px" }}>
      <Button
        href={href}
        style={{
          backgroundColor: color.ink,
          color: color.cream,
          fontFamily: mono,
          fontSize: "13px",
          fontWeight: 700,
          letterSpacing: "2px",
          textTransform: "uppercase",
          textDecoration: "none",
          padding: "16px 24px",
          display: "inline-block",
        }}
      >
        {children}
      </Button>
    </Section>
  );
}

export function Rule() {
  return <Hr style={{ borderColor: color.rule, borderTopWidth: "1px", margin: "20px 0" }} />;
}

export type EmailLine = {
  name: string;
  size: string;
  color: string;
  quantity: number;
  total: string;
  /** Absolute https image (PNG/JPG/WebP); omitted otherwise. */
  imageUrl?: string | null;
};

/** Order lines: product, size and colour, quantity, line total. */
export function ItemsTable({ lines }: { lines: EmailLine[] }) {
  return (
    <Section>
      {lines.map((line, index) => (
        <Row key={`${line.name}-${index}`} style={{ borderBottom: `1px solid ${color.rule}` }}>
          {line.imageUrl ? (
            <Column style={{ width: "64px", padding: "10px 12px 10px 0", verticalAlign: "top" }}>
              <Img
                src={line.imageUrl}
                alt=""
                width="56"
                height="70"
                style={{ display: "block", objectFit: "cover" }}
              />
            </Column>
          ) : null}
          <Column style={{ padding: "10px 8px 10px 0", verticalAlign: "top" }}>
            <Text
              style={{
                fontFamily: body,
                fontSize: "14px",
                lineHeight: "20px",
                fontWeight: 700,
                margin: 0,
                color: color.ink,
              }}
            >
              {line.name}
            </Text>
            <Text style={{ ...small, margin: "2px 0 0" }}>
              Size {line.size} · {line.color} · Qty {line.quantity}
            </Text>
          </Column>
          <Column
            style={{
              padding: "10px 0",
              verticalAlign: "top",
              textAlign: "right",
              whiteSpace: "nowrap",
            }}
          >
            <Text style={{ fontFamily: mono, fontSize: "14px", margin: 0, color: color.ink }}>
              {line.total}
            </Text>
          </Column>
        </Row>
      ))}
    </Section>
  );
}

export type EmailTotal = { label: string; value: string; strong?: boolean };

export function TotalsTable({ totals }: { totals: EmailTotal[] }) {
  return (
    <Section style={{ marginTop: "8px" }}>
      {totals.map((total) => (
        <Row key={total.label}>
          <Column style={{ padding: "4px 0" }}>
            <Text
              style={{
                fontFamily: body,
                fontSize: total.strong ? "15px" : "14px",
                fontWeight: total.strong ? 700 : 400,
                margin: 0,
                color: total.strong ? color.ink : color.muted,
              }}
            >
              {total.label}
            </Text>
          </Column>
          <Column style={{ padding: "4px 0", textAlign: "right" }}>
            <Text
              style={{
                fontFamily: mono,
                fontSize: total.strong ? "15px" : "14px",
                fontWeight: total.strong ? 700 : 400,
                margin: 0,
                color: color.ink,
              }}
            >
              {total.value}
            </Text>
          </Column>
        </Row>
      ))}
    </Section>
  );
}

/** Label/value pairs (order number, carrier, tracking…). */
export function DetailsTable({ rows }: { rows: Array<{ label: string; value: ReactNode }> }) {
  return (
    <Section>
      {rows.map((row) => (
        <Row key={row.label}>
          <Column style={{ width: "40%", padding: "4px 12px 4px 0", verticalAlign: "top" }}>
            <Text
              style={{
                ...small,
                margin: 0,
                textTransform: "uppercase",
                letterSpacing: "1px",
                fontFamily: mono,
              }}
            >
              {row.label}
            </Text>
          </Column>
          <Column style={{ padding: "4px 0", verticalAlign: "top" }}>
            <Text
              style={{
                fontFamily: body,
                fontSize: "14px",
                lineHeight: "20px",
                margin: 0,
                color: color.ink,
              }}
            >
              {row.value}
            </Text>
          </Column>
        </Row>
      ))}
    </Section>
  );
}

export function AddressLines({ lines }: { lines: string[] }) {
  return (
    <Text
      style={{
        fontFamily: body,
        fontSize: "14px",
        lineHeight: "21px",
        margin: 0,
        color: color.ink,
      }}
    >
      {lines.map((line, index) => (
        <span key={`${line}-${index}`}>
          {index ? <br /> : null}
          {line}
        </span>
      ))}
    </Text>
  );
}
