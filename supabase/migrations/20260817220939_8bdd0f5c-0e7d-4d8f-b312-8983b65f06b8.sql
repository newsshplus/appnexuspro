DO $$
DECLARE
    target_user_id uuid;
BEGIN
    -- Busca o ID do usuário pelo e-mail
    SELECT id INTO target_user_id FROM auth.users WHERE email = 'naf.dpj@gmail.com';

    IF target_user_id IS NOT NULL THEN
        -- Remove papéis existentes para evitar conflitos
        DELETE FROM public.user_roles WHERE user_id = target_user_id;
        
        -- Insere o papel de admin
        INSERT INTO public.user_roles (user_id, role)
        VALUES (target_user_id, 'admin');

        -- Garante que ele tenha permissões de menu (se a tabela existir)
        DELETE FROM public.user_menu_permissions WHERE user_id = target_user_id;
        
        INSERT INTO public.user_menu_permissions (user_id, menu_key, allowed)
        VALUES 
            (target_user_id, 'admin', true),
            (target_user_id, 'vendas', true),
            (target_user_id, 'fiscal', true),
            (target_user_id, 'operacoes', true),
            (target_user_id, 'ia', true),
            (target_user_id, 'conta', true),
            (target_user_id, 'can_upload', true);
            
        RAISE NOTICE 'Usuário naf.dpj@gmail.com promovido a admin com sucesso.';
    ELSE
        RAISE NOTICE 'Usuário naf.dpj@gmail.com não encontrado na base de dados para promoção direta.';
    END IF;
END $$;
