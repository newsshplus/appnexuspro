export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      abandoned_cart_triggers: {
        Row: {
          created_at: string
          delay_minutes: number
          id: string
          is_active: boolean
          message_template: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          delay_minutes?: number
          id?: string
          is_active?: boolean
          message_template: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          delay_minutes?: number
          id?: string
          is_active?: boolean
          message_template?: string
          updated_at?: string
        }
        Relationships: []
      }
      abandoned_carts: {
        Row: {
          assigned_seller_id: string | null
          billing_address: Json | null
          cart_created_at: string | null
          checkout_step: string | null
          coupon_code: string | null
          customer_email: string | null
          customer_group_id: number | null
          customer_name: string | null
          discount_amount: number | null
          id: string
          is_guest: boolean | null
          is_returning: boolean | null
          items: Json | null
          items_count: number | null
          last_synced_at: string | null
          magento_customer_id: string | null
          magento_order_id: string | null
          magento_quote_id: string
          magento_store_id: number | null
          order_status: string | null
          payment_method: string | null
          phone: string | null
          recovered_at: string | null
          recovered_value: number | null
          recovery_email_sent_at: string | null
          recovery_status: string | null
          shipping_address: Json | null
          shipping_method: string | null
          source_type: string | null
          store_id: number | null
          subtotal: number | null
          synced_at: string | null
          total_value: number | null
          updated_at: string | null
        }
        Insert: {
          assigned_seller_id?: string | null
          billing_address?: Json | null
          cart_created_at?: string | null
          checkout_step?: string | null
          coupon_code?: string | null
          customer_email?: string | null
          customer_group_id?: number | null
          customer_name?: string | null
          discount_amount?: number | null
          id?: string
          is_guest?: boolean | null
          is_returning?: boolean | null
          items?: Json | null
          items_count?: number | null
          last_synced_at?: string | null
          magento_customer_id?: string | null
          magento_order_id?: string | null
          magento_quote_id: string
          magento_store_id?: number | null
          order_status?: string | null
          payment_method?: string | null
          phone?: string | null
          recovered_at?: string | null
          recovered_value?: number | null
          recovery_email_sent_at?: string | null
          recovery_status?: string | null
          shipping_address?: Json | null
          shipping_method?: string | null
          source_type?: string | null
          store_id?: number | null
          subtotal?: number | null
          synced_at?: string | null
          total_value?: number | null
          updated_at?: string | null
        }
        Update: {
          assigned_seller_id?: string | null
          billing_address?: Json | null
          cart_created_at?: string | null
          checkout_step?: string | null
          coupon_code?: string | null
          customer_email?: string | null
          customer_group_id?: number | null
          customer_name?: string | null
          discount_amount?: number | null
          id?: string
          is_guest?: boolean | null
          is_returning?: boolean | null
          items?: Json | null
          items_count?: number | null
          last_synced_at?: string | null
          magento_customer_id?: string | null
          magento_order_id?: string | null
          magento_quote_id?: string
          magento_store_id?: number | null
          order_status?: string | null
          payment_method?: string | null
          phone?: string | null
          recovered_at?: string | null
          recovered_value?: number | null
          recovery_email_sent_at?: string | null
          recovery_status?: string | null
          shipping_address?: Json | null
          shipping_method?: string | null
          source_type?: string | null
          store_id?: number | null
          subtotal?: number | null
          synced_at?: string | null
          total_value?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      activity_logs: {
        Row: {
          action: string
          created_at: string
          details: string | null
          id: string
          page: string | null
          user_id: string
        }
        Insert: {
          action: string
          created_at?: string
          details?: string | null
          id?: string
          page?: string | null
          user_id: string
        }
        Update: {
          action?: string
          created_at?: string
          details?: string | null
          id?: string
          page?: string | null
          user_id?: string
        }
        Relationships: []
      }
      ai_gateways: {
        Row: {
          api_keys: Json | null
          base_url: string | null
          created_at: string
          id: string
          is_active: boolean | null
          name: string
          priority: number | null
          provider: string
          updated_at: string
        }
        Insert: {
          api_keys?: Json | null
          base_url?: string | null
          created_at?: string
          id?: string
          is_active?: boolean | null
          name: string
          priority?: number | null
          provider: string
          updated_at?: string
        }
        Update: {
          api_keys?: Json | null
          base_url?: string | null
          created_at?: string
          id?: string
          is_active?: boolean | null
          name?: string
          priority?: number | null
          provider?: string
          updated_at?: string
        }
        Relationships: []
      }
      ai_model_registry: {
        Row: {
          category: string | null
          context_window: number | null
          display_name: string | null
          id: string
          is_active: boolean | null
          is_free: boolean | null
          last_verified_at: string | null
          model_id: string
          provider: string
        }
        Insert: {
          category?: string | null
          context_window?: number | null
          display_name?: string | null
          id?: string
          is_active?: boolean | null
          is_free?: boolean | null
          last_verified_at?: string | null
          model_id: string
          provider: string
        }
        Update: {
          category?: string | null
          context_window?: number | null
          display_name?: string | null
          id?: string
          is_active?: boolean | null
          is_free?: boolean | null
          last_verified_at?: string | null
          model_id?: string
          provider?: string
        }
        Relationships: []
      }
      ai_tokens: {
        Row: {
          analyses_per_day: number
          created_at: string
          id: string
          month: number
          tokens_remaining: number
          updated_at: string
          user_id: string
          year: number
        }
        Insert: {
          analyses_per_day: number
          created_at?: string
          id?: string
          month: number
          tokens_remaining: number
          updated_at?: string
          user_id: string
          year: number
        }
        Update: {
          analyses_per_day?: number
          created_at?: string
          id?: string
          month?: number
          tokens_remaining?: number
          updated_at?: string
          user_id?: string
          year?: number
        }
        Relationships: []
      }
      ai_use_cases: {
        Row: {
          created_at: string
          credit_cost: number | null
          description: string | null
          gateway_id: string | null
          id: string
          max_tokens: number | null
          preferred_model: string | null
          task_name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          credit_cost?: number | null
          description?: string | null
          gateway_id?: string | null
          id?: string
          max_tokens?: number | null
          preferred_model?: string | null
          task_name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          credit_cost?: number | null
          description?: string | null
          gateway_id?: string | null
          id?: string
          max_tokens?: number | null
          preferred_model?: string | null
          task_name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_use_cases_gateway_id_fkey"
            columns: ["gateway_id"]
            isOneToOne: false
            referencedRelation: "ai_gateways"
            referencedColumns: ["id"]
          },
        ]
      }
      alert_rules: {
        Row: {
          ativo: boolean
          configurado_por: string | null
          created_at: string
          descricao: string | null
          destinatario: string | null
          id: string
          last_run_at: string | null
          nome: string
          state: Json
          tipo: string
          updated_at: string
        }
        Insert: {
          ativo: boolean
          configurado_por?: string | null
          created_at?: string
          descricao?: string | null
          destinatario?: string | null
          id?: string
          last_run_at?: string | null
          nome: string
          state: Json
          tipo: string
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          configurado_por?: string | null
          created_at?: string
          descricao?: string | null
          destinatario?: string | null
          id?: string
          last_run_at?: string | null
          nome?: string
          state?: Json
          tipo?: string
          updated_at?: string
        }
        Relationships: []
      }
      api_webhooks_log: {
        Row: {
          created_at: string | null
          endpoint: string | null
          id: number
          payload: Json | null
          status_code: number | null
        }
        Insert: {
          created_at?: string | null
          endpoint?: string | null
          id: number
          payload?: Json | null
          status_code?: number | null
        }
        Update: {
          created_at?: string | null
          endpoint?: string | null
          id?: number
          payload?: Json | null
          status_code?: number | null
        }
        Relationships: []
      }
      collective_goals: {
        Row: {
          ano: number
          canal: string
          created_at: string
          id: string
          membros: string[]
          mes: number
          meta_valor: number
          nome: string
          tier_bonus: number
          tier_media: number
          tier_mode: string
          tier_start: number
          tier_top: number
          updated_at: string
        }
        Insert: {
          ano: number
          canal: string
          created_at?: string
          id?: string
          membros: string[]
          mes: number
          meta_valor: number
          nome: string
          tier_bonus: number
          tier_media: number
          tier_mode: string
          tier_start: number
          tier_top: number
          updated_at?: string
        }
        Update: {
          ano?: number
          canal?: string
          created_at?: string
          id?: string
          membros?: string[]
          mes?: number
          meta_valor?: number
          nome?: string
          tier_bonus?: number
          tier_media?: number
          tier_mode?: string
          tier_start?: number
          tier_top?: number
          updated_at?: string
        }
        Relationships: []
      }
      commission_rates: {
        Row: {
          canal: string
          created_at: string
          id: string
          pct_bonus: number
          pct_media: number
          pct_start: number
          pct_top: number
          percentual: number
          thr_bonus: number
          thr_media: number
          thr_mode: string
          thr_start: number
          thr_top: number
          tier_mode: string
          vendedor: string
        }
        Insert: {
          canal: string
          created_at?: string
          id?: string
          pct_bonus: number
          pct_media: number
          pct_start: number
          pct_top: number
          percentual: number
          thr_bonus: number
          thr_media: number
          thr_mode: string
          thr_start: number
          thr_top: number
          tier_mode: string
          vendedor: string
        }
        Update: {
          canal?: string
          created_at?: string
          id?: string
          pct_bonus?: number
          pct_media?: number
          pct_start?: number
          pct_top?: number
          percentual?: number
          thr_bonus?: number
          thr_media?: number
          thr_mode?: string
          thr_start?: number
          thr_top?: number
          tier_mode?: string
          vendedor?: string
        }
        Relationships: []
      }
      credit_analyses: {
        Row: {
          ai_analysis: string | null
          capital_social: number | null
          company_name: string | null
          created_at: string
          created_by: string
          document_number: string
          document_type: string
          id: string
          reclame_aqui_nota: number | null
          reclame_aqui_total: number | null
          score: number | null
          situacao_cadastral: string | null
          snapshot: Json
          updated_at: string
          verdict: string
        }
        Insert: {
          ai_analysis?: string | null
          capital_social?: number | null
          company_name?: string | null
          created_at?: string
          created_by: string
          document_number: string
          document_type: string
          id?: string
          reclame_aqui_nota?: number | null
          reclame_aqui_total?: number | null
          score?: number | null
          situacao_cadastral?: string | null
          snapshot: Json
          updated_at?: string
          verdict: string
        }
        Update: {
          ai_analysis?: string | null
          capital_social?: number | null
          company_name?: string | null
          created_at?: string
          created_by?: string
          document_number?: string
          document_type?: string
          id?: string
          reclame_aqui_nota?: number | null
          reclame_aqui_total?: number | null
          score?: number | null
          situacao_cadastral?: string | null
          snapshot?: Json
          updated_at?: string
          verdict?: string
        }
        Relationships: []
      }
      credit_scores: {
        Row: {
          ai_analysis: string | null
          attachments: Json | null
          cnpj_data: Json | null
          company_name: string | null
          created_at: string
          document_number: string
          document_type: string
          entry_percentage: number | null
          id: string
          installments: number | null
          payment_method: string | null
          requested_amount: number | null
          risk_level: string | null
          score: number | null
          updated_at: string
          user_id: string
        }
        Insert: {
          ai_analysis?: string | null
          attachments?: Json | null
          cnpj_data?: Json | null
          company_name?: string | null
          created_at?: string
          document_number: string
          document_type: string
          entry_percentage?: number | null
          id?: string
          installments?: number | null
          payment_method?: string | null
          requested_amount?: number | null
          risk_level?: string | null
          score?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          ai_analysis?: string | null
          attachments?: Json | null
          cnpj_data?: Json | null
          company_name?: string | null
          created_at?: string
          document_number?: string
          document_type?: string
          entry_percentage?: number | null
          id?: string
          installments?: number | null
          payment_method?: string | null
          requested_amount?: number | null
          risk_level?: string | null
          score?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      crm_customers: {
        Row: {
          addresses: Json | null
          created_at: string
          date_of_birth: string | null
          default_billing_address_id: string | null
          default_shipping_address_id: string | null
          email: string | null
          first_name: string | null
          gender: number | null
          id: string
          last_name: string | null
          last_synced_at: string | null
          magento_customer_id: string | null
          magento_group_id: number | null
          magento_store_id: number | null
          magento_website_id: number | null
          phone: string | null
          sync_direction: string | null
          sync_status: string | null
          tax_vat: string | null
          updated_at: string
          user_id: string | null
          whatsapp_phone: string | null
        }
        Insert: {
          addresses?: Json | null
          created_at?: string
          date_of_birth?: string | null
          default_billing_address_id?: string | null
          default_shipping_address_id?: string | null
          email?: string | null
          first_name?: string | null
          gender?: number | null
          id?: string
          last_name?: string | null
          last_synced_at?: string | null
          magento_customer_id?: string | null
          magento_group_id?: number | null
          magento_store_id?: number | null
          magento_website_id?: number | null
          phone?: string | null
          sync_direction?: string | null
          sync_status?: string | null
          tax_vat?: string | null
          updated_at?: string
          user_id?: string | null
          whatsapp_phone?: string | null
        }
        Update: {
          addresses?: Json | null
          created_at?: string
          date_of_birth?: string | null
          default_billing_address_id?: string | null
          default_shipping_address_id?: string | null
          email?: string | null
          first_name?: string | null
          gender?: number | null
          id?: string
          last_name?: string | null
          last_synced_at?: string | null
          magento_customer_id?: string | null
          magento_group_id?: number | null
          magento_store_id?: number | null
          magento_website_id?: number | null
          phone?: string | null
          sync_direction?: string | null
          sync_status?: string | null
          tax_vat?: string | null
          updated_at?: string
          user_id?: string | null
          whatsapp_phone?: string | null
        }
        Relationships: []
      }
      custom_links: {
        Row: {
          created_at: string
          icon: string | null
          id: string
          label: string
          sort_order: number | null
          url: string
        }
        Insert: {
          created_at?: string
          icon?: string | null
          id?: string
          label: string
          sort_order?: number | null
          url: string
        }
        Update: {
          created_at?: string
          icon?: string | null
          id?: string
          label?: string
          sort_order?: number | null
          url?: string
        }
        Relationships: []
      }
      ecommerce_ai_forecasts: {
        Row: {
          accuracy_metric: number | null
          estimated_out_of_stock_date: string | null
          id: string
          last_analysis_at: string | null
          lead_time_days: number | null
          predicted_demand_next_30d: number | null
          replenishment_suggestion: number | null
          sku: string
        }
        Insert: {
          accuracy_metric?: number | null
          estimated_out_of_stock_date?: string | null
          id?: string
          last_analysis_at?: string | null
          lead_time_days?: number | null
          predicted_demand_next_30d?: number | null
          replenishment_suggestion?: number | null
          sku: string
        }
        Update: {
          accuracy_metric?: number | null
          estimated_out_of_stock_date?: string | null
          id?: string
          last_analysis_at?: string | null
          lead_time_days?: number | null
          predicted_demand_next_30d?: number | null
          replenishment_suggestion?: number | null
          sku?: string
        }
        Relationships: []
      }
      ecommerce_integrations: {
        Row: {
          access_token: string | null
          consumer_key: string | null
          consumer_secret: string | null
          created_at: string
          id: string
          is_active: boolean | null
          last_sync_at: string | null
          next_store_id: string | null
          magento_password: string | null
          magento_username: string | null
          platform: string
          store_url: string
          updated_at: string
          user_id: string
        }
        Insert: {
          access_token?: string | null
          consumer_key?: string | null
          consumer_secret?: string | null
          created_at?: string
          id?: string
          is_active?: boolean | null
          last_sync_at?: string | null
          next_store_id?: string | null
          magento_password?: string | null
          magento_username?: string | null
          platform: string
          store_url: string
          updated_at?: string
          user_id: string
        }
        Update: {
          access_token?: string | null
          consumer_key?: string | null
          consumer_secret?: string | null
          created_at?: string
          id?: string
          is_active?: boolean | null
          last_sync_at?: string | null
          next_store_id?: string | null
          magento_password?: string | null
          magento_username?: string | null
          platform?: string
          store_url?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      ecommerce_settings: {
        Row: {
          created_at: string | null
          forecast_days: number | null
          id: string
          magento_api_password: string | null
          magento_api_url: string | null
          magento_api_username: string | null
          magento_store_view_id: number | null
          stock_critical_threshold: number | null
          update_interval_minutes: number | null
          updated_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string | null
          forecast_days?: number | null
          id?: string
          magento_api_password?: string | null
          magento_api_url?: string | null
          magento_api_username?: string | null
          magento_store_view_id?: number | null
          stock_critical_threshold?: number | null
          update_interval_minutes?: number | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          forecast_days?: number | null
          id?: string
          magento_api_password?: string | null
          magento_api_url?: string | null
          magento_api_username?: string | null
          magento_store_view_id?: number | null
          stock_critical_threshold?: number | null
          update_interval_minutes?: number | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      ecommerce_sync_logs: {
        Row: {
          created_at: string
          details: Json | null
          id: string
          integration_id: string
          message: string | null
          products_synced: number | null
          products_updated: number | null
          status: string
        }
        Insert: {
          created_at?: string
          details?: Json | null
          id?: string
          integration_id: string
          message?: string | null
          products_synced?: number | null
          products_updated?: number | null
          status: string
        }
        Update: {
          created_at?: string
          details?: Json | null
          id?: string
          integration_id?: string
          message?: string | null
          products_synced?: number | null
          products_updated?: number | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_sync_logs_integration"
            columns: ["integration_id"]
            isOneToOne: false
            referencedRelation: "ecommerce_integrations"
            referencedColumns: ["id"]
          },
        ]
      }
      fiscal_items: {
        Row: {
          created_at: string
          descricao: string
          id: string
          ipi_percent: number | null
          ncm: string | null
          sku: string
          valor_lancar: number | null
          valor_prazo: number | null
          valor_promo_prazo: number | null
          valor_promo_vista: number | null
          valor_vista: number | null
        }
        Insert: {
          created_at?: string
          descricao: string
          id?: string
          ipi_percent?: number | null
          ncm?: string | null
          sku: string
          valor_lancar?: number | null
          valor_prazo?: number | null
          valor_promo_prazo?: number | null
          valor_promo_vista?: number | null
          valor_vista?: number | null
        }
        Update: {
          created_at?: string
          descricao?: string
          id?: string
          ipi_percent?: number | null
          ncm?: string | null
          sku?: string
          valor_lancar?: number | null
          valor_prazo?: number | null
          valor_promo_prazo?: number | null
          valor_promo_vista?: number | null
          valor_vista?: number | null
        }
        Relationships: []
      }
      follow_ups: {
        Row: {
          cart_id: string | null
          contacted: boolean | null
          id: string
          reason: string | null
          salesperson: string | null
          status: string | null
          summary: string | null
          updated_at: string | null
        }
        Insert: {
          cart_id?: string | null
          contacted?: boolean | null
          id?: string
          reason?: string | null
          salesperson?: string | null
          status?: string | null
          summary?: string | null
          updated_at?: string | null
        }
        Update: {
          cart_id?: string | null
          contacted?: boolean | null
          id?: string
          reason?: string | null
          salesperson?: string | null
          status?: string | null
          summary?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_follow_ups_cart"
            columns: ["cart_id"]
            isOneToOne: false
            referencedRelation: "abandoned_carts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_follow_ups_cart"
            columns: ["cart_id"]
            isOneToOne: false
            referencedRelation: "magento_abandoned_carts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_follow_ups_cart"
            columns: ["cart_id"]
            isOneToOne: false
            referencedRelation: "vw_unified_abandoned_carts"
            referencedColumns: ["id"]
          },
        ]
      }
      freight_edit_logs: {
        Row: {
          created_at: string
          field_name: string
          freight_record_id: string
          id: string
          new_value: string | null
          old_value: string | null
          user_email: string
          user_id: string
        }
        Insert: {
          created_at?: string
          field_name: string
          freight_record_id: string
          id?: string
          new_value?: string | null
          old_value?: string | null
          user_email: string
          user_id: string
        }
        Update: {
          created_at?: string
          field_name?: string
          freight_record_id?: string
          id?: string
          new_value?: string | null
          old_value?: string | null
          user_email?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_freight_edit_logs_record"
            columns: ["freight_record_id"]
            isOneToOne: false
            referencedRelation: "freight_records"
            referencedColumns: ["id"]
          },
        ]
      }
      freight_records: {
        Row: {
          auditado: boolean
          auditado_em: string | null
          auditado_por: string | null
          canal: string
          created_at: string
          data_emissao: string
          empresa: string
          id: string
          numero_conhecimento: string | null
          numero_nf: string
          numero_pedido: string
          numero_pedido_magento: string | null
          peso_embalagem: number | null
          tipo_frete: string | null
          transportadora: string
          updated_at: string
          valor_cotacao: number | null
          valor_frete_cliente: number
          valor_pago_transportadora: number | null
          vendedor: string
        }
        Insert: {
          auditado: boolean
          auditado_em?: string | null
          auditado_por?: string | null
          canal: string
          created_at?: string
          data_emissao: string
          empresa: string
          id?: string
          numero_conhecimento?: string | null
          numero_nf: string
          numero_pedido: string
          numero_pedido_magento?: string | null
          peso_embalagem?: number | null
          tipo_frete?: string | null
          transportadora: string
          updated_at?: string
          valor_cotacao?: number | null
          valor_frete_cliente: number
          valor_pago_transportadora?: number | null
          vendedor: string
        }
        Update: {
          auditado?: boolean
          auditado_em?: string | null
          auditado_por?: string | null
          canal?: string
          created_at?: string
          data_emissao?: string
          empresa?: string
          id?: string
          numero_conhecimento?: string | null
          numero_nf?: string
          numero_pedido?: string
          numero_pedido_magento?: string | null
          peso_embalagem?: number | null
          tipo_frete?: string | null
          transportadora?: string
          updated_at?: string
          valor_cotacao?: number | null
          valor_frete_cliente?: number
          valor_pago_transportadora?: number | null
          vendedor?: string
        }
        Relationships: []
      }
      google_feed_products: {
        Row: {
          availability: string | null
          brand: string | null
          created_at: string
          description: string | null
          gtin: string | null
          id: string
          image_link: string | null
          link: string | null
          price: number | null
          product_id: string
          product_type: string | null
          sale_price: number | null
          sale_price_effective_date_end: string | null
          sale_price_effective_date_start: string | null
          title: string
        }
        Insert: {
          availability?: string | null
          brand?: string | null
          created_at?: string
          description?: string | null
          gtin?: string | null
          id?: string
          image_link?: string | null
          link?: string | null
          price?: number | null
          product_id: string
          product_type?: string | null
          sale_price?: number | null
          sale_price_effective_date_end?: string | null
          sale_price_effective_date_start?: string | null
          title: string
        }
        Update: {
          availability?: string | null
          brand?: string | null
          created_at?: string
          description?: string | null
          gtin?: string | null
          id?: string
          image_link?: string | null
          link?: string | null
          price?: number | null
          product_id?: string
          product_type?: string | null
          sale_price?: number | null
          sale_price_effective_date_end?: string | null
          sale_price_effective_date_start?: string | null
          title?: string
        }
        Relationships: []
      }
      import_cost_snapshots: {
        Row: {
          batch_id: string
          cost_delta_brl: number
          created_at: string
          current_rate: number
          id: string
          last_sale_price_brl: number | null
          margin_delta_pct: number | null
          new_cost_brl: number
          new_margin_pct: number | null
          old_margin_pct: number | null
          product_name: string | null
          rate_variation_pct: number
          reference_cost_brl: number
          reference_rate: number
          sku: string
        }
        Insert: {
          batch_id: string
          cost_delta_brl: number
          created_at?: string
          current_rate: number
          id?: string
          last_sale_price_brl?: number | null
          margin_delta_pct?: number | null
          new_cost_brl: number
          new_margin_pct?: number | null
          old_margin_pct?: number | null
          product_name?: string | null
          rate_variation_pct: number
          reference_cost_brl: number
          reference_rate: number
          sku: string
        }
        Update: {
          batch_id?: string
          cost_delta_brl?: number
          created_at?: string
          current_rate?: number
          id?: string
          last_sale_price_brl?: number | null
          margin_delta_pct?: number | null
          new_cost_brl?: number
          new_margin_pct?: number | null
          old_margin_pct?: number | null
          product_name?: string | null
          rate_variation_pct?: number
          reference_cost_brl?: number
          reference_rate?: number
          sku?: string
        }
        Relationships: []
      }
      inventory_settings: {
        Row: {
          default_profit_margin_pct: number | null
          id: string
          updated_at: string | null
        }
        Insert: {
          default_profit_margin_pct?: number | null
          id?: string
          updated_at?: string | null
        }
        Update: {
          default_profit_margin_pct?: number | null
          id?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      magento_active_quotes: {
        Row: {
          created_at: string | null
          customer_email: string | null
          customer_id: number | null
          grand_total: number | null
          id: string
          is_active: boolean | null
          items: Json | null
          quote_id: number
          subtotal: number | null
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          customer_email?: string | null
          customer_id?: number | null
          grand_total?: number | null
          id?: string
          is_active?: boolean | null
          items?: Json | null
          quote_id: number
          subtotal?: number | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          customer_email?: string | null
          customer_id?: number | null
          grand_total?: number | null
          id?: string
          is_active?: boolean | null
          items?: Json | null
          quote_id?: number
          subtotal?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      magento_api_health_logs: {
        Row: {
          created_at: string
          endpoint: string
          error_message: string | null
          id: string
          response_time_ms: number | null
          status_code: number | null
        }
        Insert: {
          created_at?: string
          endpoint: string
          error_message?: string | null
          id?: string
          response_time_ms?: number | null
          status_code?: number | null
        }
        Update: {
          created_at?: string
          endpoint?: string
          error_message?: string | null
          id?: string
          response_time_ms?: number | null
          status_code?: number | null
        }
        Relationships: []
      }
      magento_api_tokens: {
        Row: {
          access_token: string | null
          access_token_secret: string | null
          consumer_key: string | null
          consumer_secret: string | null
          created_at: string
          expires_at: string | null
          id: string
          is_active: boolean | null
          last_error: string | null
          last_verified_at: string | null
          metadata: Json | null
          store_url: string
          token_type: string
          token_value: string
          updated_at: string
        }
        Insert: {
          access_token?: string | null
          access_token_secret?: string | null
          consumer_key?: string | null
          consumer_secret?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean | null
          last_error?: string | null
          last_verified_at?: string | null
          metadata?: Json | null
          store_url: string
          token_type: string
          token_value: string
          updated_at?: string
        }
        Update: {
          access_token?: string | null
          access_token_secret?: string | null
          consumer_key?: string | null
          consumer_secret?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean | null
          last_error?: string | null
          last_verified_at?: string | null
          metadata?: Json | null
          store_url?: string
          token_type?: string
          token_value?: string
          updated_at?: string
        }
        Relationships: []
      }
      magento_competitor_prices: {
        Row: {
          competitor_name: string | null
          competitor_price: number | null
          competitor_url: string | null
          created_at: string | null
          id: string
          last_check_at: string | null
          our_price: number | null
          product_name: string | null
          sku: string
          source: string
          updated_at: string | null
        }
        Insert: {
          competitor_name?: string | null
          competitor_price?: number | null
          competitor_url?: string | null
          created_at?: string | null
          id?: string
          last_check_at?: string | null
          our_price?: number | null
          product_name?: string | null
          sku: string
          source: string
          updated_at?: string | null
        }
        Update: {
          competitor_name?: string | null
          competitor_price?: number | null
          competitor_url?: string | null
          created_at?: string | null
          id?: string
          last_check_at?: string | null
          our_price?: number | null
          product_name?: string | null
          sku?: string
          source?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      magento_coupons_usage: {
        Row: {
          coupon_code: string
          created_at: string | null
          discount_amount: number | null
          discount_description: string | null
          grand_total: number | null
          id: string
          last_used_at: string | null
          report_date: string | null
          subtotal: number | null
          uses_count: number | null
        }
        Insert: {
          coupon_code: string
          created_at?: string | null
          discount_amount?: number | null
          discount_description?: string | null
          grand_total?: number | null
          id?: string
          last_used_at?: string | null
          report_date?: string | null
          subtotal?: number | null
          uses_count?: number | null
        }
        Update: {
          coupon_code?: string
          created_at?: string | null
          discount_amount?: number | null
          discount_description?: string | null
          grand_total?: number | null
          id?: string
          last_used_at?: string | null
          report_date?: string | null
          subtotal?: number | null
          uses_count?: number | null
        }
        Relationships: []
      }
      magento_customer_sync_log: {
        Row: {
          changes_applied: Json | null
          created_at: string
          crm_customer_id: string | null
          direction: string
          error_message: string | null
          id: string
          magento_customer_id: string | null
          status: string
        }
        Insert: {
          changes_applied?: Json | null
          created_at?: string
          crm_customer_id?: string | null
          direction: string
          error_message?: string | null
          id?: string
          magento_customer_id?: string | null
          status?: string
        }
        Update: {
          changes_applied?: Json | null
          created_at?: string
          crm_customer_id?: string | null
          direction?: string
          error_message?: string | null
          id?: string
          magento_customer_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "magento_customer_sync_log_crm_customer_id_fkey"
            columns: ["crm_customer_id"]
            isOneToOne: false
            referencedRelation: "crm_customers"
            referencedColumns: ["id"]
          },
        ]
      }
      magento_inventory: {
        Row: {
          id: string
          is_in_stock: boolean | null
          product_name: string | null
          qty: number | null
          sku: string
          updated_at: string | null
        }
        Insert: {
          id?: string
          is_in_stock?: boolean | null
          product_name?: string | null
          qty?: number | null
          sku: string
          updated_at?: string | null
        }
        Update: {
          id?: string
          is_in_stock?: boolean | null
          product_name?: string | null
          qty?: number | null
          sku?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      magento_inventory_logs: {
        Row: {
          id: string
          recorded_at: string | null
          sku: string
          stock_qty: number
        }
        Insert: {
          id?: string
          recorded_at?: string | null
          sku: string
          stock_qty: number
        }
        Update: {
          id?: string
          recorded_at?: string | null
          sku?: string
          stock_qty?: number
        }
        Relationships: []
      }
      magento_order_items: {
        Row: {
          base_cost: number | null
          created_at: string | null
          discount_amount: number | null
          discount_percent: number | null
          id: string
          magento_item_id: string
          name: string
          order_id: string | null
          original_price: number | null
          parent_item_id: string | null
          price: number
          product_type: string | null
          qty_ordered: number
          row_total: number
          sku: string
          tax_amount: number | null
          tax_percent: number | null
          weight: number | null
        }
        Insert: {
          base_cost?: number | null
          created_at?: string | null
          discount_amount?: number | null
          discount_percent?: number | null
          id?: string
          magento_item_id: string
          name: string
          order_id?: string | null
          original_price?: number | null
          parent_item_id?: string | null
          price: number
          product_type?: string | null
          qty_ordered: number
          row_total: number
          sku: string
          tax_amount?: number | null
          tax_percent?: number | null
          weight?: number | null
        }
        Update: {
          base_cost?: number | null
          created_at?: string | null
          discount_amount?: number | null
          discount_percent?: number | null
          id?: string
          magento_item_id?: string
          name?: string
          order_id?: string | null
          original_price?: number | null
          parent_item_id?: string | null
          price?: number
          product_type?: string | null
          qty_ordered?: number
          row_total?: number
          sku?: string
          tax_amount?: number | null
          tax_percent?: number | null
          weight?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_magento_order_items_order"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "magento_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_magento_order_items_order"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "vw_magento_orders_timeline"
            referencedColumns: ["id"]
          },
        ]
      }
      magento_order_status_history: {
        Row: {
          changed_at: string
          comment: string | null
          created_at: string
          id: string
          increment_id: string | null
          magento_order_id: string
          new_status: string
          notified_customer: boolean | null
          order_id: string | null
          previous_status: string | null
          synced_at: string | null
        }
        Insert: {
          changed_at?: string
          comment?: string | null
          created_at?: string
          id?: string
          increment_id?: string | null
          magento_order_id: string
          new_status: string
          notified_customer?: boolean | null
          order_id?: string | null
          previous_status?: string | null
          synced_at?: string | null
        }
        Update: {
          changed_at?: string
          comment?: string | null
          created_at?: string
          id?: string
          increment_id?: string | null
          magento_order_id?: string
          new_status?: string
          notified_customer?: boolean | null
          order_id?: string | null
          previous_status?: string | null
          synced_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "magento_order_status_history_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "magento_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "magento_order_status_history_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "vw_magento_orders_timeline"
            referencedColumns: ["id"]
          },
        ]
      }
      magento_orders: {
        Row: {
          billing_address: Json | null
          canal: string | null
          coupon_code: string | null
          created_at: string | null
          customer_email: string | null
          customer_group_id: number | null
          customer_id: string | null
          customer_name: string | null
          customer_note: string | null
          customer_phone: string | null
          discount_amount: number | null
          id: string
          increment_id: string
          items_payload: Json | null
          last_status_synced_at: string | null
          magento_order_id: string
          magento_store_id: number | null
          order_date: string
          origin: string | null
          payment_method: string | null
          pdv_pedido_id: number | null
          shipping_address: Json | null
          shipping_amount: number | null
          shipping_method: string | null
          source_platform: string | null
          status: string
          subtotal: number | null
          tax_amount: number | null
          total_amount: number
          total_qty_ordered: number | null
          updated_at: string | null
          weight: number | null
        }
        Insert: {
          billing_address?: Json | null
          canal?: string | null
          coupon_code?: string | null
          created_at?: string | null
          customer_email?: string | null
          customer_group_id?: number | null
          customer_id?: string | null
          customer_name?: string | null
          customer_note?: string | null
          customer_phone?: string | null
          discount_amount?: number | null
          id?: string
          increment_id: string
          items_payload?: Json | null
          last_status_synced_at?: string | null
          magento_order_id: string
          magento_store_id?: number | null
          order_date: string
          origin?: string | null
          payment_method?: string | null
          pdv_pedido_id?: number | null
          shipping_address?: Json | null
          shipping_amount?: number | null
          shipping_method?: string | null
          source_platform?: string | null
          status: string
          subtotal?: number | null
          tax_amount?: number | null
          total_amount: number
          total_qty_ordered?: number | null
          updated_at?: string | null
          weight?: number | null
        }
        Update: {
          billing_address?: Json | null
          canal?: string | null
          coupon_code?: string | null
          created_at?: string | null
          customer_email?: string | null
          customer_group_id?: number | null
          customer_id?: string | null
          customer_name?: string | null
          customer_note?: string | null
          customer_phone?: string | null
          discount_amount?: number | null
          id?: string
          increment_id?: string
          items_payload?: Json | null
          last_status_synced_at?: string | null
          magento_order_id?: string
          magento_store_id?: number | null
          order_date?: string
          origin?: string | null
          payment_method?: string | null
          pdv_pedido_id?: number | null
          shipping_address?: Json | null
          shipping_amount?: number | null
          shipping_method?: string | null
          source_platform?: string | null
          status?: string
          subtotal?: number | null
          tax_amount?: number | null
          total_amount?: number
          total_qty_ordered?: number | null
          updated_at?: string | null
          weight?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "magento_orders_pdv_pedido_id_fkey"
            columns: ["pdv_pedido_id"]
            isOneToOne: false
            referencedRelation: "pdv_pedidos_assistidos"
            referencedColumns: ["id"]
          },
        ]
      }
      magento_product_reports: {
        Row: {
          created_at: string | null
          id: string
          name: string | null
          profit: number | null
          report_date: string
          revenue: number | null
          sku: string
          sold_count: number | null
          views_count: number | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          name?: string | null
          profit?: number | null
          report_date: string
          revenue?: number | null
          sku: string
          sold_count?: number | null
          views_count?: number | null
        }
        Update: {
          created_at?: string | null
          id?: string
          name?: string | null
          profit?: number | null
          report_date?: string
          revenue?: number | null
          sku?: string
          sold_count?: number | null
          views_count?: number | null
        }
        Relationships: []
      }
      magento_promotional_rules: {
        Row: {
          actions_serialized: Json | null
          conditions_serialized: Json | null
          created_at: string | null
          description: string | null
          discount_amount: number | null
          discount_step: number | null
          from_date: string | null
          id: string
          is_active: boolean | null
          name: string
          rule_id: number
          to_date: string | null
          updated_at: string | null
        }
        Insert: {
          actions_serialized?: Json | null
          conditions_serialized?: Json | null
          created_at?: string | null
          description?: string | null
          discount_amount?: number | null
          discount_step?: number | null
          from_date?: string | null
          id?: string
          is_active?: boolean | null
          name: string
          rule_id: number
          to_date?: string | null
          updated_at?: string | null
        }
        Update: {
          actions_serialized?: Json | null
          conditions_serialized?: Json | null
          created_at?: string | null
          description?: string | null
          discount_amount?: number | null
          discount_step?: number | null
          from_date?: string | null
          id?: string
          is_active?: boolean | null
          name?: string
          rule_id?: number
          to_date?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      magento_search_terms: {
        Row: {
          created_at: string | null
          id: string
          last_search_at: string | null
          report_date: string | null
          results_count: number | null
          term: string
          updated_at: string | null
          uses_count: number | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          last_search_at?: string | null
          report_date?: string | null
          results_count?: number | null
          term: string
          updated_at?: string | null
          uses_count?: number | null
        }
        Update: {
          created_at?: string | null
          id?: string
          last_search_at?: string | null
          report_date?: string | null
          results_count?: number | null
          term?: string
          updated_at?: string | null
          uses_count?: number | null
        }
        Relationships: []
      }
      magento_stock_sync_log: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          new_qty: number
          previous_qty: number | null
          sku: string
          source: string
          status: string
          sync_direction: string
        }
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          new_qty: number
          previous_qty?: number | null
          sku: string
          source: string
          status?: string
          sync_direction: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          new_qty?: number
          previous_qty?: number | null
          sku?: string
          source?: string
          status?: string
          sync_direction?: string
        }
        Relationships: []
      }
      magento_sync_config: {
        Row: {
          config_key: string
          config_value: string | null
          created_at: string
          description: string | null
          id: string
          is_encrypted: boolean | null
          updated_at: string
        }
        Insert: {
          config_key: string
          config_value?: string | null
          created_at?: string
          description?: string | null
          id?: string
          is_encrypted?: boolean | null
          updated_at?: string
        }
        Update: {
          config_key?: string
          config_value?: string | null
          created_at?: string
          description?: string | null
          id?: string
          is_encrypted?: boolean | null
          updated_at?: string
        }
        Relationships: []
      }
      magento_sync_schedule: {
        Row: {
          created_at: string
          id: string
          interval_seconds: number
          is_enabled: boolean | null
          items_processed: number | null
          last_error: string | null
          last_run_at: string | null
          last_success_at: string | null
          run_count: number | null
          sync_type: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          interval_seconds?: number
          is_enabled?: boolean | null
          items_processed?: number | null
          last_error?: string | null
          last_run_at?: string | null
          last_success_at?: string | null
          run_count?: number | null
          sync_type: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          interval_seconds?: number
          is_enabled?: boolean | null
          items_processed?: number | null
          last_error?: string | null
          last_run_at?: string | null
          last_success_at?: string | null
          run_count?: number | null
          sync_type?: string
          updated_at?: string
        }
        Relationships: []
      }
      magento_webhook_events: {
        Row: {
          created_at: string
          entity_id: string | null
          entity_type: string | null
          error_message: string | null
          event_type: string
          id: string
          payload: Json | null
          processed: boolean | null
          processed_at: string | null
          retry_count: number | null
        }
        Insert: {
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          error_message?: string | null
          event_type: string
          id?: string
          payload?: Json | null
          processed?: boolean | null
          processed_at?: string | null
          retry_count?: number | null
        }
        Update: {
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          error_message?: string | null
          event_type?: string
          id?: string
          payload?: Json | null
          processed?: boolean | null
          processed_at?: string | null
          retry_count?: number | null
        }
        Relationships: []
      }
      mensagens: {
        Row: {
          conteudo: string | null
          created_at: string | null
          id: number
          status: string | null
          telefone: string | null
        }
        Insert: {
          conteudo?: string | null
          created_at?: string | null
          id: number
          status?: string | null
          telefone?: string | null
        }
        Update: {
          conteudo?: string | null
          created_at?: string | null
          id?: number
          status?: string | null
          telefone?: string | null
        }
        Relationships: []
      }
      ncm_directory: {
        Row: {
          ano_ato: string | null
          codigo: string
          created_at: string
          data_fim: string | null
          data_inicio: string | null
          descricao: string
          id: string
          numero_ato: string | null
          tipo_ato: string | null
        }
        Insert: {
          ano_ato?: string | null
          codigo: string
          created_at?: string
          data_fim?: string | null
          data_inicio?: string | null
          descricao: string
          id?: string
          numero_ato?: string | null
          tipo_ato?: string | null
        }
        Update: {
          ano_ato?: string | null
          codigo?: string
          created_at?: string
          data_fim?: string | null
          data_inicio?: string | null
          descricao?: string
          id?: string
          numero_ato?: string | null
          tipo_ato?: string | null
        }
        Relationships: []
      }
      notification_reads: {
        Row: {
          id: string
          notification_id: string
          read_at: string
          user_id: string
        }
        Insert: {
          id?: string
          notification_id: string
          read_at: string
          user_id: string
        }
        Update: {
          id?: string
          notification_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_notification_reads_notification"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_targets: {
        Row: {
          id: string
          notification_id: string
          user_id: string
        }
        Insert: {
          id?: string
          notification_id: string
          user_id: string
        }
        Update: {
          id?: string
          notification_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_notification_targets_notification"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          created_at: string
          id: string
          message: string
          sender_id: string
          target_type: string
          title: string
        }
        Insert: {
          created_at?: string
          id?: string
          message: string
          sender_id: string
          target_type: string
          title: string
        }
        Update: {
          created_at?: string
          id?: string
          message?: string
          sender_id?: string
          target_type?: string
          title?: string
        }
        Relationships: []
      }
      pdv_discount_authorizations: {
        Row: {
          authorized_at: string | null
          authorized_by: string | null
          created_at: string | null
          discount_percentage: number | null
          discounted_price: number
          id: string
          original_price: number
          pdv_pedido_id: number | null
          requested_by: string | null
          sku: string | null
          status: string | null
        }
        Insert: {
          authorized_at?: string | null
          authorized_by?: string | null
          created_at?: string | null
          discount_percentage?: number | null
          discounted_price: number
          id?: string
          original_price: number
          pdv_pedido_id?: number | null
          requested_by?: string | null
          sku?: string | null
          status?: string | null
        }
        Update: {
          authorized_at?: string | null
          authorized_by?: string | null
          created_at?: string | null
          discount_percentage?: number | null
          discounted_price?: number
          id?: string
          original_price?: number
          pdv_pedido_id?: number | null
          requested_by?: string | null
          sku?: string | null
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pdv_discount_authorizations_pdv_pedido_id_fkey"
            columns: ["pdv_pedido_id"]
            isOneToOne: false
            referencedRelation: "pdv_pedidos_assistidos"
            referencedColumns: ["id"]
          },
        ]
      }
      pdv_orders_magento_queue: {
        Row: {
          created_at: string
          customer_data: Json | null
          discount_data: Json | null
          error_message: string | null
          id: string
          magento_increment_id: string | null
          magento_order_id: string | null
          max_retries: number | null
          next_retry_at: string | null
          payload: Json
          payment_data: Json | null
          pdv_pedido_id: number
          retry_count: number | null
          sent_at: string | null
          shipping_data: Json | null
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          customer_data?: Json | null
          discount_data?: Json | null
          error_message?: string | null
          id?: string
          magento_increment_id?: string | null
          magento_order_id?: string | null
          max_retries?: number | null
          next_retry_at?: string | null
          payload: Json
          payment_data?: Json | null
          pdv_pedido_id: number
          retry_count?: number | null
          sent_at?: string | null
          shipping_data?: Json | null
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          customer_data?: Json | null
          discount_data?: Json | null
          error_message?: string | null
          id?: string
          magento_increment_id?: string | null
          magento_order_id?: string | null
          max_retries?: number | null
          next_retry_at?: string | null
          payload?: Json
          payment_data?: Json | null
          pdv_pedido_id?: number
          retry_count?: number | null
          sent_at?: string | null
          shipping_data?: Json | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pdv_orders_magento_queue_pdv_pedido_id_fkey"
            columns: ["pdv_pedido_id"]
            isOneToOne: false
            referencedRelation: "pdv_pedidos_assistidos"
            referencedColumns: ["id"]
          },
        ]
      }
      pdv_pedidos_assistidos: {
        Row: {
          cliente_cpf_cnpj: string | null
          cliente_email: string | null
          cliente_nome: string | null
          cliente_telefone: string | null
          created_at: string | null
          id: number
          itens: Json
          link_pagamento: string | null
          margem_lucro: number | null
          status: string | null
          valor_desconto: number | null
          valor_frete: number | null
          valor_imposto: number | null
          valor_total: number
          vendedor_id: string | null
        }
        Insert: {
          cliente_cpf_cnpj?: string | null
          cliente_email?: string | null
          cliente_nome?: string | null
          cliente_telefone?: string | null
          created_at?: string | null
          id: number
          itens: Json
          link_pagamento?: string | null
          margem_lucro?: number | null
          status?: string | null
          valor_desconto?: number | null
          valor_frete?: number | null
          valor_imposto?: number | null
          valor_total: number
          vendedor_id?: string | null
        }
        Update: {
          cliente_cpf_cnpj?: string | null
          cliente_email?: string | null
          cliente_nome?: string | null
          cliente_telefone?: string | null
          created_at?: string | null
          id?: number
          itens?: Json
          link_pagamento?: string | null
          margem_lucro?: number | null
          status?: string | null
          valor_desconto?: number | null
          valor_frete?: number | null
          valor_imposto?: number | null
          valor_total?: number
          vendedor_id?: string | null
        }
        Relationships: []
      }
      pim_produtos_seo: {
        Row: {
          descricao_html_ia: string | null
          descricao_original: string | null
          id: number
          meta_description: string | null
          meta_title: string | null
          nome_original: string | null
          nome_otimizado_ia: string | null
          sku: string
          status_otimizacao: string | null
          updated_at: string | null
        }
        Insert: {
          descricao_html_ia?: string | null
          descricao_original?: string | null
          id: number
          meta_description?: string | null
          meta_title?: string | null
          nome_original?: string | null
          nome_otimizado_ia?: string | null
          sku: string
          status_otimizacao?: string | null
          updated_at?: string | null
        }
        Update: {
          descricao_html_ia?: string | null
          descricao_original?: string | null
          id?: number
          meta_description?: string | null
          meta_title?: string | null
          nome_original?: string | null
          nome_otimizado_ia?: string | null
          sku?: string
          status_otimizacao?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      product_info_cache: {
        Row: {
          brand: string | null
          category: string | null
          created_at: string | null
          description: string | null
          ean: string
          image_url: string | null
          main_materials: string[] | null
          name: string
          ncm: string | null
          technical_specs: Json | null
          updated_at: string | null
        }
        Insert: {
          brand?: string | null
          category?: string | null
          created_at?: string | null
          description?: string | null
          ean: string
          image_url?: string | null
          main_materials?: string[] | null
          name: string
          ncm?: string | null
          technical_specs?: Json | null
          updated_at?: string | null
        }
        Update: {
          brand?: string | null
          category?: string | null
          created_at?: string | null
          description?: string | null
          ean?: string
          image_url?: string | null
          main_materials?: string[] | null
          name?: string
          ncm?: string | null
          technical_specs?: Json | null
          updated_at?: string | null
        }
        Relationships: []
      }
      products: {
        Row: {
          attribute_set_id: number | null
          average_cost_brl: number | null
          configurable_children: Json | null
          created_at: string | null
          discount_rules: Json | null
          is_imported: boolean
          is_in_stock: boolean | null
          last_magento_sync_at: string | null
          last_priced_at: string | null
          last_sale_price_brl: number | null
          magento_categories: Json | null
          magento_media_gallery: Json | null
          magento_product_id: string | null
          magento_status: number | null
          magento_visibility: number | null
          manage_stock: boolean | null
          name: string
          parent_sku: string | null
          product_type: string | null
          reference_cost_brl: number | null
          reference_exchange_rate: number | null
          sku: string
          special_price: number | null
          special_price_from_date: string | null
          special_price_to_date: string | null
          stock_available: number | null
          stock_qty: number | null
          tier_prices: Json | null
          updated_at: string | null
          weight: number | null
        }
        Insert: {
          attribute_set_id?: number | null
          average_cost_brl?: number | null
          configurable_children?: Json | null
          created_at?: string | null
          discount_rules?: Json | null
          is_imported: boolean
          is_in_stock?: boolean | null
          last_magento_sync_at?: string | null
          last_priced_at?: string | null
          last_sale_price_brl?: number | null
          magento_categories?: Json | null
          magento_media_gallery?: Json | null
          magento_product_id?: string | null
          magento_status?: number | null
          magento_visibility?: number | null
          manage_stock?: boolean | null
          name: string
          parent_sku?: string | null
          product_type?: string | null
          reference_cost_brl?: number | null
          reference_exchange_rate?: number | null
          sku: string
          special_price?: number | null
          special_price_from_date?: string | null
          special_price_to_date?: string | null
          stock_available?: number | null
          stock_qty?: number | null
          tier_prices?: Json | null
          updated_at?: string | null
          weight?: number | null
        }
        Update: {
          attribute_set_id?: number | null
          average_cost_brl?: number | null
          configurable_children?: Json | null
          created_at?: string | null
          discount_rules?: Json | null
          is_imported?: boolean
          is_in_stock?: boolean | null
          last_magento_sync_at?: string | null
          last_priced_at?: string | null
          last_sale_price_brl?: number | null
          magento_categories?: Json | null
          magento_media_gallery?: Json | null
          magento_product_id?: string | null
          magento_status?: number | null
          magento_visibility?: number | null
          manage_stock?: boolean | null
          name?: string
          parent_sku?: string | null
          product_type?: string | null
          reference_cost_brl?: number | null
          reference_exchange_rate?: number | null
          sku?: string
          special_price?: number | null
          special_price_from_date?: string | null
          special_price_to_date?: string | null
          stock_available?: number | null
          stock_qty?: number | null
          tier_prices?: Json | null
          updated_at?: string | null
          weight?: number | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          email: string | null
          full_name: string | null
          id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          full_name?: string | null
          id?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          full_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      purchases: {
        Row: {
          created_at: string | null
          exchange_rate_brl: number | null
          id: string
          product_name: string | null
          purchase_date: string
          quantity_bought: number
          sku: string | null
          supplier: string | null
          taxes_usd: number | null
          total_value_brl: number | null
          total_value_usd: number | null
          total_with_taxes_usd: number | null
          unit_cost_total_brl: number | null
          unit_value_usd: number | null
        }
        Insert: {
          created_at?: string | null
          exchange_rate_brl?: number | null
          id?: string
          product_name?: string | null
          purchase_date: string
          quantity_bought: number
          sku?: string | null
          supplier?: string | null
          taxes_usd?: number | null
          total_value_brl?: number | null
          total_value_usd?: number | null
          total_with_taxes_usd?: number | null
          unit_cost_total_brl?: number | null
          unit_value_usd?: number | null
        }
        Update: {
          created_at?: string | null
          exchange_rate_brl?: number | null
          id?: string
          product_name?: string | null
          purchase_date?: string
          quantity_bought?: number
          sku?: string | null
          supplier?: string | null
          taxes_usd?: number | null
          total_value_brl?: number | null
          total_value_usd?: number | null
          total_with_taxes_usd?: number | null
          unit_cost_total_brl?: number | null
          unit_value_usd?: number | null
        }
        Relationships: []
      }
      reclame_aqui_complaints: {
        Row: {
          company_name: string | null
          company_query: string
          company_slug: string | null
          complaints: Json | null
          created_at: string
          fetched_at: string
          id: string
          raw_meta: Json | null
          source: string
          stats: Json | null
          year: number | null
        }
        Insert: {
          company_name?: string | null
          company_query: string
          company_slug?: string | null
          complaints?: Json | null
          created_at?: string
          fetched_at: string
          id?: string
          raw_meta?: Json | null
          source: string
          stats?: Json | null
          year?: number | null
        }
        Update: {
          company_name?: string | null
          company_query?: string
          company_slug?: string | null
          complaints?: Json | null
          created_at?: string
          fetched_at?: string
          id?: string
          raw_meta?: Json | null
          source?: string
          stats?: Json | null
          year?: number | null
        }
        Relationships: []
      }
      sales: {
        Row: {
          created_at: string | null
          id: string
          product_name: string | null
          quantity_sold: number
          sale_date: string
          sku: string | null
          total_price_brl: number | null
          unit_price_brl: number | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          product_name?: string | null
          quantity_sold: number
          sale_date: string
          sku?: string | null
          total_price_brl?: number | null
          unit_price_brl?: number | null
        }
        Update: {
          created_at?: string | null
          id?: string
          product_name?: string | null
          quantity_sold?: number
          sale_date?: string
          sku?: string | null
          total_price_brl?: number | null
          unit_price_brl?: number | null
        }
        Relationships: []
      }
      sales_orders: {
        Row: {
          canal_norm: string | null
          categoria_norm: string | null
          is_faturavel: boolean | null
          status_class: string | null
          valor_faturavel: number | null
          canal: string | null
          categoria: string | null
          cidade: string | null
          cliente: string
          created_at: string
          crm_customer_id: string | null
          customer_email: string | null
          customer_phone: string | null
          data_pedido: string
          descricao: string
          discount_applied: number | null
          empresa: string | null
          estado: string | null
          forma_pagto: string | null
          icms_uf_destino: number | null
          id: string
          magento_order_id: string | null
          magento_status: string | null
          magento_synced_at: string | null
          matriz_filial: string | null
          nome_cliente: string | null
          numero_pedido: string
          observacoes: string | null
          payment_method: string | null
          quantidade: number
          requisicao_parceiro: string | null
          shipping_method: string | null
          sku: string
          status: string
          tipo_cliente: string | null
          tipo_frete: string | null
          transportadora: string | null
          valor_frete: number | null
          valor_sem_frete: number | null
          valor_total: number
          valor_unitario: number
          vendedora: string
        }
        Insert: {
          canal?: string | null
          categoria?: string | null
          cidade?: string | null
          cliente: string
          created_at?: string
          crm_customer_id?: string | null
          customer_email?: string | null
          customer_phone?: string | null
          data_pedido: string
          descricao: string
          discount_applied?: number | null
          empresa?: string | null
          estado?: string | null
          forma_pagto?: string | null
          icms_uf_destino?: number | null
          id?: string
          magento_order_id?: string | null
          magento_status?: string | null
          magento_synced_at?: string | null
          matriz_filial?: string | null
          nome_cliente?: string | null
          numero_pedido: string
          observacoes?: string | null
          payment_method?: string | null
          quantidade: number
          requisicao_parceiro?: string | null
          shipping_method?: string | null
          sku: string
          status: string
          tipo_cliente?: string | null
          tipo_frete?: string | null
          transportadora?: string | null
          valor_frete?: number | null
          valor_sem_frete?: number | null
          valor_total: number
          valor_unitario: number
          vendedora: string
        }
        Update: {
          canal?: string | null
          categoria?: string | null
          cidade?: string | null
          cliente?: string
          created_at?: string
          crm_customer_id?: string | null
          customer_email?: string | null
          customer_phone?: string | null
          data_pedido?: string
          descricao?: string
          discount_applied?: number | null
          empresa?: string | null
          estado?: string | null
          forma_pagto?: string | null
          icms_uf_destino?: number | null
          id?: string
          magento_order_id?: string | null
          magento_status?: string | null
          magento_synced_at?: string | null
          matriz_filial?: string | null
          nome_cliente?: string | null
          numero_pedido?: string
          observacoes?: string | null
          payment_method?: string | null
          quantidade?: number
          requisicao_parceiro?: string | null
          shipping_method?: string | null
          sku?: string
          status?: string
          tipo_cliente?: string | null
          tipo_frete?: string | null
          transportadora?: string | null
          valor_frete?: number | null
          valor_sem_frete?: number | null
          valor_total?: number
          valor_unitario?: number
          vendedora?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_orders_crm_customer_id_fkey"
            columns: ["crm_customer_id"]
            isOneToOne: false
            referencedRelation: "crm_customers"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_validations: {
        Row: {
          id: string
          note: string | null
          numero_pedido: string
          validated_at: string
          validated_by: string
          validated_by_email: string | null
          validated_by_name: string | null
        }
        Insert: {
          id?: string
          note?: string | null
          numero_pedido: string
          validated_at: string
          validated_by: string
          validated_by_email?: string | null
          validated_by_name?: string | null
        }
        Update: {
          id?: string
          note?: string | null
          numero_pedido?: string
          validated_at?: string
          validated_by?: string
          validated_by_email?: string | null
          validated_by_name?: string | null
        }
        Relationships: []
      }
      seller_assignments: {
        Row: {
          category_id: string | null
          created_at: string
          id: string
          seller_name: string
          user_id: string
        }
        Insert: {
          category_id?: string | null
          created_at?: string
          id?: string
          seller_name: string
          user_id: string
        }
        Update: {
          category_id?: string | null
          created_at?: string
          id?: string
          seller_name?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_seller_assignments_category"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "seller_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      seller_categories: {
        Row: {
          created_at: string
          id: string
          name: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      seller_coupons: {
        Row: {
          coupon_code: string
          created_at: string
          id: string
          seller_name: string
        }
        Insert: {
          coupon_code: string
          created_at?: string
          id?: string
          seller_name: string
        }
        Update: {
          coupon_code?: string
          created_at?: string
          id?: string
          seller_name?: string
        }
        Relationships: []
      }
      seller_goals: {
        Row: {
          ano: number
          bonus_semanal: number
          canal: string
          created_at: string
          id: string
          mes: number
          meta_semanal: number
          meta_valor: number
          vendedor: string
        }
        Insert: {
          ano: number
          bonus_semanal: number
          canal: string
          created_at?: string
          id?: string
          mes: number
          meta_semanal: number
          meta_valor: number
          vendedor: string
        }
        Update: {
          ano?: number
          bonus_semanal?: number
          canal?: string
          created_at?: string
          id?: string
          mes?: number
          meta_semanal?: number
          meta_valor?: number
          vendedor?: string
        }
        Relationships: []
      }
      system_settings: {
        Row: {
          key: string
          updated_at: string
          value: string
        }
        Insert: {
          key: string
          updated_at?: string
          value: string
        }
        Update: {
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      tipi_change_log: {
        Row: {
          created_at: string
          descricao: string | null
          detected_at: string
          ex: string | null
          id: string
          ncm: string
          new_aliquota: string
          old_aliquota: string | null
        }
        Insert: {
          created_at?: string
          descricao?: string | null
          detected_at: string
          ex?: string | null
          id?: string
          ncm: string
          new_aliquota: string
          old_aliquota?: string | null
        }
        Update: {
          created_at?: string
          descricao?: string | null
          detected_at?: string
          ex?: string | null
          id?: string
          ncm?: string
          new_aliquota?: string
          old_aliquota?: string | null
        }
        Relationships: []
      }
      tipi_ncm: {
        Row: {
          aliquota: string | null
          created_at: string
          descricao: string
          ex: string | null
          id: string
          ncm: string
        }
        Insert: {
          aliquota?: string | null
          created_at?: string
          descricao: string
          ex?: string | null
          id?: string
          ncm: string
        }
        Update: {
          aliquota?: string | null
          created_at?: string
          descricao?: string
          ex?: string | null
          id?: string
          ncm?: string
        }
        Relationships: []
      }
      transportadoras_catalog: {
        Row: {
          created_at: string
          id: string
          nome: string
        }
        Insert: {
          created_at?: string
          id?: string
          nome: string
        }
        Update: {
          created_at?: string
          id?: string
          nome?: string
        }
        Relationships: []
      }
      user_menu_permissions: {
        Row: {
          allowed: boolean
          id: string
          menu_key: string
          user_id: string
        }
        Insert: {
          allowed: boolean
          id?: string
          menu_key: string
          user_id: string
        }
        Update: {
          allowed?: boolean
          id?: string
          menu_key?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      whatsapp_campaigns: {
        Row: {
          created_at: string | null
          id: string
          is_active: boolean | null
          message_template: string
          name: string
          target_audience: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          message_template: string
          name: string
          target_audience: string
        }
        Update: {
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          message_template?: string
          name?: string
          target_audience?: string
        }
        Relationships: []
      }
      whatsapp_conversations: {
        Row: {
          cart_id: string | null
          contact_avatar: string | null
          contact_name: string | null
          contact_phone: string
          created_at: string | null
          id: string
          inbox_id: string
          last_message_at: string | null
          last_message_preview: string | null
          organization_id: string
          pdv_pedido_id: number | null
          status: string | null
          unread_count: number | null
          updated_at: string | null
        }
        Insert: {
          cart_id?: string | null
          contact_avatar?: string | null
          contact_name?: string | null
          contact_phone: string
          created_at?: string | null
          id?: string
          inbox_id: string
          last_message_at?: string | null
          last_message_preview?: string | null
          organization_id: string
          pdv_pedido_id?: number | null
          status?: string | null
          unread_count?: number | null
          updated_at?: string | null
        }
        Update: {
          cart_id?: string | null
          contact_avatar?: string | null
          contact_name?: string | null
          contact_phone?: string
          created_at?: string | null
          id?: string
          inbox_id?: string
          last_message_at?: string | null
          last_message_preview?: string | null
          organization_id?: string
          pdv_pedido_id?: number | null
          status?: string | null
          unread_count?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_whatsapp_conversations_inbox"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_conversations_cart_id_fkey"
            columns: ["cart_id"]
            isOneToOne: false
            referencedRelation: "abandoned_carts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_conversations_cart_id_fkey"
            columns: ["cart_id"]
            isOneToOne: false
            referencedRelation: "magento_abandoned_carts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_conversations_cart_id_fkey"
            columns: ["cart_id"]
            isOneToOne: false
            referencedRelation: "vw_unified_abandoned_carts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_conversations_pdv_pedido_id_fkey"
            columns: ["pdv_pedido_id"]
            isOneToOne: false
            referencedRelation: "pdv_pedidos_assistidos"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_inbox_permissions: {
        Row: {
          can_read: boolean | null
          can_send: boolean | null
          id: string
          inbox_id: string
          user_id: string
        }
        Insert: {
          can_read?: boolean | null
          can_send?: boolean | null
          id?: string
          inbox_id: string
          user_id: string
        }
        Update: {
          can_read?: boolean | null
          can_send?: boolean | null
          id?: string
          inbox_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_whatsapp_inbox_permissions_inbox"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_inboxes"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_inboxes: {
        Row: {
          created_at: string | null
          evolution_api_key: string
          evolution_api_url: string
          id: string
          instance_name: string
          name: string
          organization_id: string
          phone_number: string | null
          qr_code: string | null
          status: string | null
          updated_at: string | null
          webhook_secret: string | null
        }
        Insert: {
          created_at?: string | null
          evolution_api_key: string
          evolution_api_url: string
          id?: string
          instance_name: string
          name: string
          organization_id: string
          phone_number?: string | null
          qr_code?: string | null
          status?: string | null
          updated_at?: string | null
          webhook_secret?: string | null
        }
        Update: {
          created_at?: string | null
          evolution_api_key?: string
          evolution_api_url?: string
          id?: string
          instance_name?: string
          name?: string
          organization_id?: string
          phone_number?: string | null
          qr_code?: string | null
          status?: string | null
          updated_at?: string | null
          webhook_secret?: string | null
        }
        Relationships: []
      }
      whatsapp_messages: {
        Row: {
          content: string | null
          context_id: string | null
          context_type: string | null
          conversation_id: string
          created_at: string | null
          direction: string
          external_message_id: string | null
          id: string
          inbox_id: string
          media_type: string | null
          media_url: string | null
          organization_id: string
          status: string | null
        }
        Insert: {
          content?: string | null
          context_id?: string | null
          context_type?: string | null
          conversation_id: string
          created_at?: string | null
          direction: string
          external_message_id?: string | null
          id?: string
          inbox_id: string
          media_type?: string | null
          media_url?: string | null
          organization_id: string
          status?: string | null
        }
        Update: {
          content?: string | null
          context_id?: string | null
          context_type?: string | null
          conversation_id?: string
          created_at?: string | null
          direction?: string
          external_message_id?: string | null
          id?: string
          inbox_id?: string
          media_type?: string | null
          media_url?: string | null
          organization_id?: string
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fk_whatsapp_messages_conversation"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_whatsapp_messages_inbox"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_inboxes"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      magento_abandoned_carts: {
        Row: {
          assigned_seller_id: string | null
          checkout_step: string | null
          customer_email: string | null
          customer_name: string | null
          id: string | null
          is_returning: boolean | null
          items: Json | null
          items_count: number | null
          magento_customer_id: string | null
          magento_order_id: string | null
          magento_quote_id: string | null
          order_status: string | null
          phone: string | null
          recovered_at: string | null
          recovered_value: number | null
          recovery_email_sent_at: string | null
          recovery_status: string | null
          source_type: string | null
          synced_at: string | null
          total_value: number | null
          updated_at: string | null
        }
        Insert: {
          assigned_seller_id?: string | null
          checkout_step?: string | null
          customer_email?: string | null
          customer_name?: string | null
          id?: string | null
          is_returning?: boolean | null
          items?: Json | null
          items_count?: number | null
          magento_customer_id?: string | null
          magento_order_id?: string | null
          magento_quote_id?: string | null
          order_status?: string | null
          phone?: string | null
          recovered_at?: string | null
          recovered_value?: number | null
          recovery_email_sent_at?: string | null
          recovery_status?: string | null
          source_type?: string | null
          synced_at?: string | null
          total_value?: number | null
          updated_at?: string | null
        }
        Update: {
          assigned_seller_id?: string | null
          checkout_step?: string | null
          customer_email?: string | null
          customer_name?: string | null
          id?: string | null
          is_returning?: boolean | null
          items?: Json | null
          items_count?: number | null
          magento_customer_id?: string | null
          magento_order_id?: string | null
          magento_quote_id?: string | null
          order_status?: string | null
          phone?: string | null
          recovered_at?: string | null
          recovered_value?: number | null
          recovery_email_sent_at?: string | null
          recovery_status?: string | null
          source_type?: string | null
          synced_at?: string | null
          total_value?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      vw_dashboard_stats: {
        Row: {
          recovered_carts_count: number | null
          recovered_carts_value: number | null
          total_discounts_applied: number | null
          total_sales: number | null
          whatsapp_messages_sent: number | null
        }
        Relationships: []
      }
      vw_magento_coupons_report: {
        Row: {
          coupon_code: string | null
          created_at: string | null
          discount_amount: number | null
          discount_description: string | null
          grand_total: number | null
          report_month: number | null
          report_year: number | null
          subtotal: number | null
          uses_count: number | null
        }
        Relationships: []
      }
      vw_magento_orders_timeline: {
        Row: {
          coupon_code: string | null
          customer_email: string | null
          customer_name: string | null
          customer_phone: string | null
          discount_amount: number | null
          id: string | null
          increment_id: string | null
          last_status_synced_at: string | null
          magento_order_id: string | null
          order_date: string | null
          origin: string | null
          payment_method: string | null
          pdv_pedido_id: number | null
          shipping_amount: number | null
          shipping_method: string | null
          status: string | null
          status_timeline: Json | null
          subtotal: number | null
          total_amount: number | null
        }
        Insert: {
          coupon_code?: string | null
          customer_email?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          discount_amount?: number | null
          id?: string | null
          increment_id?: string | null
          last_status_synced_at?: string | null
          magento_order_id?: string | null
          order_date?: string | null
          origin?: string | null
          payment_method?: string | null
          pdv_pedido_id?: number | null
          shipping_amount?: number | null
          shipping_method?: string | null
          status?: string | null
          status_timeline?: never
          subtotal?: number | null
          total_amount?: number | null
        }
        Update: {
          coupon_code?: string | null
          customer_email?: string | null
          customer_name?: string | null
          customer_phone?: string | null
          discount_amount?: number | null
          id?: string | null
          increment_id?: string | null
          last_status_synced_at?: string | null
          magento_order_id?: string | null
          order_date?: string | null
          origin?: string | null
          payment_method?: string | null
          pdv_pedido_id?: number | null
          shipping_amount?: number | null
          shipping_method?: string | null
          status?: string | null
          status_timeline?: never
          subtotal?: number | null
          total_amount?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "magento_orders_pdv_pedido_id_fkey"
            columns: ["pdv_pedido_id"]
            isOneToOne: false
            referencedRelation: "pdv_pedidos_assistidos"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_pdv_discount_audit: {
        Row: {
          authorized_at: string | null
          authorized_by_email: string | null
          created_at: string | null
          discount_percentage: number | null
          discount_value: number | null
          discounted_price: number | null
          id: string | null
          original_price: number | null
          pdv_pedido_id: number | null
          requested_by_email: string | null
          status: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pdv_discount_authorizations_pdv_pedido_id_fkey"
            columns: ["pdv_pedido_id"]
            isOneToOne: false
            referencedRelation: "pdv_pedidos_assistidos"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_unified_abandoned_carts: {
        Row: {
          assigned_seller_id: string | null
          cart_created_at: string | null
          checkout_step: string | null
          coupon_code: string | null
          crm_first_name: string | null
          crm_last_name: string | null
          crm_whatsapp_phone: string | null
          customer_email: string | null
          customer_name: string | null
          id: string | null
          is_returning: boolean | null
          items: Json | null
          items_count: number | null
          last_synced_at: string | null
          magento_customer_id: string | null
          magento_quote_id: string | null
          phone: string | null
          recovered_at: string | null
          recovered_value: number | null
          recovery_email_sent_at: string | null
          recovery_status: string | null
          seller_name: string | null
          source_type: string | null
          total_value: number | null
          updated_at: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      enqueue_pdv_order_to_magento: {
        Args: { p_pdv_pedido_id: number }
        Returns: string
      }
      fn_process_webhook_event: {
        Args: { p_event_id: string }
        Returns: undefined
      }
      get_active_magento_token: { Args: never; Returns: string }
      get_magento_config: { Args: { p_key: string }; Returns: string }
      has_role: { Args: { role_name: string }; Returns: boolean }
      update_magento_sync_timestamp: {
        Args: { p_key: string }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "admin" | "seller" | "user" | "financeiro" | "gerente" | "marketing" | "superadmin"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "seller", "user", "financeiro", "gerente", "marketing", "superadmin"],
    },
  },
} as const
