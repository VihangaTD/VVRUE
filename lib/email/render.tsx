import "server-only";

import { render } from "react-email";

import AdminNewOrderEmail, {
  adminNewOrderSubject,
  type AdminNewOrderProps,
} from "@/lib/email/templates/admin-new-order";
import ContactNotificationEmail, {
  contactNotificationSubject,
  type ContactNotificationProps,
} from "@/lib/email/templates/contact-notification";
import DeliveryConfirmationEmail, {
  deliveryConfirmationSubject,
  type DeliveryConfirmationProps,
} from "@/lib/email/templates/delivery-confirmation";
import NewsletterConfirmEmail, {
  newsletterConfirmSubject,
  type NewsletterConfirmProps,
} from "@/lib/email/templates/newsletter-confirm";
import OrderCancelledEmail, {
  orderCancelledSubject,
  type OrderCancelledProps,
} from "@/lib/email/templates/order-cancelled";
import OrderConfirmationEmail, {
  orderConfirmationSubject,
  type OrderConfirmationProps,
} from "@/lib/email/templates/order-confirmation";
import PaymentFailedEmail, {
  paymentFailedSubject,
  type PaymentFailedProps,
} from "@/lib/email/templates/payment-failed";
import RefundConfirmationEmail, {
  refundConfirmationSubject,
  type RefundConfirmationProps,
} from "@/lib/email/templates/refund-confirmation";
import ReviewInvitationEmail, {
  reviewInvitationSubject,
  type ReviewInvitationProps,
} from "@/lib/email/templates/review-invitation";
import ShippingConfirmationEmail, {
  shippingConfirmationSubject,
  type ShippingConfirmationProps,
} from "@/lib/email/templates/shipping-confirmation";

/**
 * Every transactional template, keyed by the `template` recorded on
 * EmailEvent. Each renders to HTML plus a plain-text alternative.
 */
type Templates = {
  "order-confirmation": OrderConfirmationProps;
  "admin-new-order": AdminNewOrderProps;
  "shipping-confirmation": ShippingConfirmationProps;
  "delivery-confirmation": DeliveryConfirmationProps;
  "payment-failed": PaymentFailedProps;
  refund: RefundConfirmationProps;
  "review-invitation": ReviewInvitationProps;
  "contact-notification": ContactNotificationProps;
  "order-cancelled": OrderCancelledProps;
  "newsletter-confirm": NewsletterConfirmProps;
};

export type TemplateKey = keyof Templates;

type Definition<P> = {
  label: string;
  Component: ((props: P) => React.ReactElement) & { PreviewProps: P };
  subject: (props: P) => string;
};

export const EMAIL_TEMPLATES: { [K in TemplateKey]: Definition<Templates[K]> } = {
  "order-confirmation": {
    label: "Order confirmation",
    Component: OrderConfirmationEmail,
    subject: orderConfirmationSubject,
  },
  "admin-new-order": {
    label: "New order (store)",
    Component: AdminNewOrderEmail,
    subject: adminNewOrderSubject,
  },
  "shipping-confirmation": {
    label: "Shipping confirmation",
    Component: ShippingConfirmationEmail,
    subject: shippingConfirmationSubject,
  },
  "delivery-confirmation": {
    label: "Delivery confirmation",
    Component: DeliveryConfirmationEmail,
    subject: deliveryConfirmationSubject,
  },
  "payment-failed": {
    label: "Payment failed",
    Component: PaymentFailedEmail,
    subject: paymentFailedSubject,
  },
  refund: {
    label: "Refund confirmation",
    Component: RefundConfirmationEmail,
    subject: refundConfirmationSubject,
  },
  "review-invitation": {
    label: "Review invitation",
    Component: ReviewInvitationEmail,
    subject: reviewInvitationSubject,
  },
  "contact-notification": {
    label: "Contact form (store)",
    Component: ContactNotificationEmail,
    subject: contactNotificationSubject,
  },
  "order-cancelled": {
    label: "Order cancelled",
    Component: OrderCancelledEmail,
    subject: orderCancelledSubject,
  },
  "newsletter-confirm": {
    label: "Newsletter confirmation",
    Component: NewsletterConfirmEmail,
    subject: newsletterConfirmSubject,
  },
};

export function isTemplateKey(value: string): value is TemplateKey {
  return Object.hasOwn(EMAIL_TEMPLATES, value);
}

export async function renderEmail<K extends TemplateKey>(key: K, props: Templates[K]) {
  const { Component, subject } = EMAIL_TEMPLATES[key] as unknown as Definition<Templates[K]>;
  const element = <Component {...props} />;
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
  return { subject: subject(props), html, text };
}

/** Sample render for the admin preview (fixed demo data, never real customers). */
export function renderPreview(key: TemplateKey) {
  const { Component } = EMAIL_TEMPLATES[key] as unknown as Definition<Templates[typeof key]>;
  return renderEmail(key, Component.PreviewProps as Templates[typeof key]);
}
