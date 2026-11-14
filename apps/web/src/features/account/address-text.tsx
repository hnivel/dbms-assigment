import type { ShippingAddress } from '@bk-mart/shared';

/** An address as it is written on a parcel: street, city, then the phone number. */
export function AddressText({ address }: { address: ShippingAddress }) {
  return (
    <address className="text-sm not-italic">
      <span className="block font-medium">{address.line}</span>
      <span className="block text-muted-foreground">{address.city}</span>
      <span className="block text-muted-foreground">{address.phone}</span>
    </address>
  );
}
