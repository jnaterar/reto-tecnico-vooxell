import Link from 'next/link';

export default function PromotionNotFound() {
  return (
    <section aria-labelledby="not-found-title">
      <h1 id="not-found-title">Promoción no encontrada</h1>
      <p>La promoción solicitada no existe o el identificador proporcionado no es válido.</p>
      <Link href="/promotions">Volver al listado de promociones</Link>
    </section>
  );
}
