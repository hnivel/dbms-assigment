const priceFormat = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });

export const formatPrice = (amount: number) => priceFormat.format(amount);

const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium' });

export const formatDate = (iso: string) => dateFormat.format(new Date(iso));
