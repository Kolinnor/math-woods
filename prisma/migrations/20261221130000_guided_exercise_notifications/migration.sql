-- Notify a problem's author when someone adds a hint or a guided exercise to it.
ALTER TYPE "NotificationType" ADD VALUE 'HINT_ADDED';
ALTER TYPE "NotificationType" ADD VALUE 'GUIDED_EXERCISE_ADDED';
