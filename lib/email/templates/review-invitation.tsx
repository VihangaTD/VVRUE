import { Column, Img, Row, Section, Text } from "react-email";

import {
  color,
  EmailShell,
  Eyebrow,
  Paragraph,
  PrimaryButton,
  SAMPLE_BRAND,
  small,
  Title,
  type EmailBrandProps,
} from "@/lib/email/components";

export type ReviewInvitationProduct = {
  name: string;
  variant: string;
  /** Single-use, expiring link for this product (verified purchase). */
  reviewUrl: string;
  /** Absolute https image, or null. */
  imageUrl: string | null;
};

export type ReviewInvitationProps = {
  brand: EmailBrandProps;
  firstName: string;
  orderNumber: string;
  products: ReviewInvitationProduct[];
  expiresOn: string;
};

export const reviewInvitationSubject = (props: Pick<ReviewInvitationProps, "brand">) =>
  `How's the fit? Review your ${props.brand.storeName} order`;

/** Sent a configurable number of days after delivery (Settings → Reviews). */
export default function ReviewInvitationEmail(props: ReviewInvitationProps) {
  return (
    <EmailShell
      brand={props.brand}
      preview="Two minutes, and it helps the next person pick their size."
      footerNote={`You're receiving this once because you placed order ${props.orderNumber}. Each link works once and expires on ${props.expiresOn}.`}
    >
      <Eyebrow>Order {props.orderNumber}</Eyebrow>
      <Title>How&apos;s the fit?</Title>
      <Paragraph>
        {props.firstName ? `${props.firstName}, y` : "Y"}ou&apos;ve had your pieces for a few days.
        A quick review (fit, feel, how the wash looks) helps the next person choose their size. Your
        review is marked as a verified purchase.
      </Paragraph>
      {props.products.map((product) => (
        <Section
          key={product.reviewUrl}
          style={{ borderTop: `1px solid ${color.rule}`, paddingTop: "16px", marginTop: "8px" }}
        >
          <Row>
            {product.imageUrl ? (
              <Column style={{ width: "72px", verticalAlign: "top", paddingRight: "12px" }}>
                <Img
                  src={product.imageUrl}
                  alt=""
                  width="60"
                  height="75"
                  style={{ display: "block" }}
                />
              </Column>
            ) : null}
            <Column style={{ verticalAlign: "top" }}>
              <Text
                style={{
                  fontFamily: "Arial, Helvetica, sans-serif",
                  fontSize: "15px",
                  fontWeight: 700,
                  margin: 0,
                  color: color.ink,
                }}
              >
                {product.name}
              </Text>
              <Text style={{ ...small, margin: "2px 0 0" }}>{product.variant}</Text>
            </Column>
          </Row>
          <PrimaryButton href={product.reviewUrl}>Review {product.name}</PrimaryButton>
        </Section>
      ))}
    </EmailShell>
  );
}

ReviewInvitationEmail.PreviewProps = {
  brand: SAMPLE_BRAND,
  firstName: "Alex",
  orderNumber: "VV-001042",
  products: [
    {
      name: "Faded Logo Heavyweight Tee",
      variant: "Washed Black · L",
      reviewUrl: "https://www.example.com/reviews/write?token=sample",
      imageUrl: null,
    },
  ],
  expiresOn: "January 2, 2027",
} satisfies ReviewInvitationProps;
