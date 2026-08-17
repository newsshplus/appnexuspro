import React, { useState, useEffect } from 'react';

interface ResponsiveIframeProps {
  src: string;
  title?: string;
}

/**
 * ResponsiveIframe - A component that renders a responsive iframe
 * with 100% width and height of its parent, including advanced features
 * like full screen, microphone, and camera access.
 */
export const ResponsiveIframe: React.FC<ResponsiveIframeProps> = ({ 
  src, 
  title = "Conteúdo Externo" 
}) => {
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    // Reset state when src changes
    setIsLoading(true);
    setHasError(false);
  }, [src]);

  const handleLoad = () => {
    setIsLoading(false);
  };

  const handleError = () => {
    setIsLoading(false);
    setHasError(true);
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-background min-h-[400px]">
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center bg-background/80 z-10">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
        </div>
      )}

      {hasError ? (
        <div className="flex flex-col items-center justify-center h-full p-6 text-center">
          <p className="text-destructive font-medium mb-2">Não foi possível carregar o conteúdo.</p>
          <p className="text-muted-foreground text-sm">O navegador pode não suportar este recurso ou o site externo bloqueou o carregamento via iframe.</p>
          <a 
            href={src} 
            target="_blank" 
            rel="noopener noreferrer"
            className="mt-4 px-4 py-2 bg-primary text-primary-foreground rounded-md hover:opacity-90 transition-opacity"
          >
            Abrir em uma nova aba
          </a>
        </div>
      ) : (
        <iframe
          src={src}
          title={title}
          className="w-full h-full border-none m-0 p-0"
          allowFullScreen
          allow="microphone; camera; display-capture; autoplay; encrypted-media; picture-in-picture"
          onLoad={handleLoad}
          onError={handleError}
          loading="lazy"
        >
          <p>Seu navegador não suporta iframes. Por favor, <a href={src}>clique aqui para acessar o conteúdo</a>.</p>
        </iframe>
      )}
    </div>
  );
};

export default ResponsiveIframe;
