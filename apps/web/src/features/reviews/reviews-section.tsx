import type { PublicUser, Review } from '@bk-mart/shared';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { toast } from 'sonner';
import { Pagination } from '@/components/pagination';
import { Button } from '@/components/ui/button';
import { useCurrentUser } from '@/features/auth/api';
import { ApiError } from '@/lib/api-client';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  REVIEWS_PAGE_SIZE,
  useCreateReview,
  useDeleteReview,
  useProductReviews,
  useUpdateReview,
} from './api';
import { ReviewForm } from './review-form';
import { Stars } from './stars';

/**
 * Reviews carry only the author's name, not an id, so this is a display hint: the API
 * still checks ownership on edit and delete and answers 404 for someone else's review.
 */
const looksOwn = (review: Review, user: PublicUser | null | undefined) =>
  user != null && review.authorName === user.fullName;

function createErrorMessage(error: Error) {
  if (error instanceof ApiError && error.status === 409) {
    return 'You have already reviewed this product. Edit your existing review instead.';
  }
  return error.message;
}

export function ReviewsSection({ productId }: { productId: number }) {
  const { data: user } = useCurrentUser();
  const location = useLocation();
  const [page, setPage] = useState(1);
  const [writing, setWriting] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);

  const reviews = useProductReviews(productId, page);
  const create = useCreateReview(productId);
  const update = useUpdateReview(productId);
  const remove = useDeleteReview(productId);

  const totalPages = reviews.data
    ? Math.max(1, Math.ceil(reviews.data.total / REVIEWS_PAGE_SIZE))
    : 1;

  const closeCreate = () => {
    setWriting(false);
    create.reset();
  };
  const closeEdit = () => {
    setEditingId(null);
    update.reset();
  };

  const deleteReview = (id: number) => {
    if (!window.confirm('Delete your review?')) return;
    remove.mutate(id, {
      onSuccess: () => toast.success('Review deleted'),
      onError: (error) => toast.error(error.message),
    });
  };

  return (
    <section className="space-y-4" aria-labelledby="reviews-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="reviews-heading" className="text-lg font-semibold">
          Reviews{reviews.data ? ` (${reviews.data.total})` : ''}
        </h2>
        {user ? (
          !writing && (
            <Button variant="outline" size="sm" onClick={() => setWriting(true)}>
              Write a review
            </Button>
          )
        ) : (
          <Button variant="outline" size="sm" asChild>
            <Link to="/login" state={{ from: location.pathname }}>
              Log in to write a review
            </Link>
          </Button>
        )}
      </div>

      {writing && (
        <div className="rounded-xl border bg-card p-4">
          <p className="mb-3 text-sm text-muted-foreground">
            Only customers who have received this product can review it.
          </p>
          <ReviewForm
            submitLabel="Post review"
            isPending={create.isPending}
            error={create.error ? createErrorMessage(create.error) : null}
            onCancel={closeCreate}
            onSubmit={(values) =>
              create.mutate(values, {
                onSuccess: () => {
                  closeCreate();
                  setPage(1);
                  toast.success('Thanks for your review');
                },
              })
            }
          />
        </div>
      )}

      {reviews.isPending && <p className="text-muted-foreground">Loading reviews...</p>}

      {reviews.isError && (
        <div className="space-y-2">
          <p className="text-destructive">Could not load reviews: {reviews.error.message}</p>
          <Button variant="outline" size="sm" onClick={() => void reviews.refetch()}>
            Try again
          </Button>
        </div>
      )}

      {reviews.data && reviews.data.items.length === 0 && (
        <p className="text-muted-foreground">No reviews yet.</p>
      )}

      {reviews.data && reviews.data.items.length > 0 && (
        <ul className={cn('space-y-3', reviews.isPlaceholderData && 'opacity-60')}>
          {reviews.data.items.map((review) => (
            <li key={review.id} className="rounded-xl border bg-card p-4">
              {editingId === review.id ? (
                <ReviewForm
                  initial={{ rating: review.rating, body: review.body }}
                  submitLabel="Save changes"
                  isPending={update.isPending}
                  error={update.error?.message}
                  onCancel={closeEdit}
                  onSubmit={(values) =>
                    update.mutate(
                      { id: review.id, ...values },
                      {
                        onSuccess: () => {
                          closeEdit();
                          toast.success('Review updated');
                        },
                      },
                    )
                  }
                />
              ) : (
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Stars value={review.rating} />
                    <span className="font-medium">{review.authorName}</span>
                    <span className="text-muted-foreground">{formatDate(review.createdAt)}</span>
                  </div>
                  {review.body && <p className="whitespace-pre-line">{review.body}</p>}
                  {looksOwn(review, user) && (
                    <div className="flex gap-2 pt-1">
                      <Button variant="ghost" size="xs" onClick={() => setEditingId(review.id)}>
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={remove.isPending}
                        onClick={() => deleteReview(review.id)}
                      >
                        Delete
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
    </section>
  );
}
