import { pickupAddressLine, siteConfig } from "@/lib/site-config";

export function PickupAddress() {
  return (
    <>
      {pickupAddressLine}, <span className="pickup-postal-code">CEP {siteConfig.pickupLocation.postalCode}</span>
    </>
  );
}

export function PickupLocation() {
  const pickup = siteConfig.pickupLocation;
  return (
    <>
      <h2>Retirada em São Paulo</h2>
      <p><strong>{pickup.name}</strong> · <PickupAddress />.</p>
      <p>{pickup.note}</p>
    </>
  );
}
