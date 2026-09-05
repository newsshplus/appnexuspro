import { useState, useCallback } from "react";
import { toast } from "@/hooks/use-toast";

interface UseErrorHandlerOptions {
  showToast?: boolean;
  logError?: boolean;
  retryable?: boolean;
}

export function useErrorHandler(options: UseErrorHandlerOptions = {}) {
  const { showToast = true, logError = true, retryable = false } = options;
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const handleError = useCallback((err: unknown, context?: string) => {
    const error = err instanceof Error ? err : new Error(String(err));
    setError(error);

    if (logError) {
      console.error(`[Error${context ? ` in ${context}` : ""}]:`, error);
    }

    if (showToast) {
      toast({
        title: "Erro",
        description: error.message || "Ocorreu um erro inesperado",
        variant: "destructive",
      });
    }
  }, [logError, showToast]);

  const clearError = useCallback(() => {
    setError(null);
    setRetryCount(0);
  }, []);

  const withErrorHandling = useCallback(async <T>(
    fn: () => Promise<T>,
    context?: string
  ): Promise<T | null> => {
    setLoading(true);
    clearError();
    try {
      const result = await fn();
      return result;
    } catch (err) {
      handleError(err, context);
      return null;
    } finally {
      setLoading(false);
    }
  }, [clearError, handleError]);

  const retry = useCallback(async <T>(
    fn: () => Promise<T>,
    maxRetries = 3,
    context?: string
  ): Promise<T | null> => {
    setRetryCount(0);
    for (let i = 0; i <= maxRetries; i++) {
      const result = await withErrorHandling(fn, context);
      if (result !== null) return result;
      if (i < maxRetries) {
        setRetryCount(i + 1);
        await new Promise(resolve => setTimeout(resolve, 1000 * (i + 1)));
      }
    }
    return null;
  }, [withErrorHandling]);

  return {
    error,
    loading,
    retryCount,
    handleError,
    clearError,
    withErrorHandling,
    retry,
  };
}

export default useErrorHandler;