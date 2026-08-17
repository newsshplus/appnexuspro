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
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      app_settings: {
        Row: {
          id: string
          key: string
          updated_at: string
          value: Json
        }
        Insert: {
          id?: string
          key: string
          updated_at?: string
          value?: Json
        }
        Update: {
          id?: string
          key?: string
          updated_at?: string
          value?: Json
        }
        Relationships: []
      }
      booking_change_requests: {
        Row: {
          admin_response: string | null
          booking_id: string | null
          client_email: string
          created_at: string
          id: string
          message: string
          request_type: string
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          admin_response?: string | null
          booking_id?: string | null
          client_email: string
          created_at?: string
          id?: string
          message: string
          request_type?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_response?: string | null
          booking_id?: string | null
          client_email?: string
          created_at?: string
          id?: string
          message?: string
          request_type?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_change_requests_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_services: {
        Row: {
          booking_id: string
          created_at: string
          id: string
          service_id: string
          service_name: string
          service_price: number
        }
        Insert: {
          booking_id: string
          created_at?: string
          id?: string
          service_id: string
          service_name?: string
          service_price?: number
        }
        Update: {
          booking_id?: string
          created_at?: string
          id?: string
          service_id?: string
          service_name?: string
          service_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "booking_services_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_services_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          address: string | null
          booking_date: string
          booking_time: string
          client_email: string
          client_id: string | null
          client_name: string
          client_phone: string
          client_record_id: string | null
          created_at: string
          delivery_fee: number
          discount_amount: number
          discount_at: string | null
          discount_by: string | null
          discount_type: string
          discount_value: number
          id: string
          locale: string
          location_type: string
          notes: string | null
          original_price: number | null
          rejection_reason: string | null
          service_id: string | null
          staff_id: string | null
          status: string
          total_price: number
          updated_at: string
          zone_id: string | null
        }
        Insert: {
          address?: string | null
          booking_date: string
          booking_time: string
          client_email?: string
          client_id?: string | null
          client_name?: string
          client_phone?: string
          client_record_id?: string | null
          created_at?: string
          delivery_fee?: number
          discount_amount?: number
          discount_at?: string | null
          discount_by?: string | null
          discount_type?: string
          discount_value?: number
          id?: string
          locale?: string
          location_type: string
          notes?: string | null
          original_price?: number | null
          rejection_reason?: string | null
          service_id?: string | null
          staff_id?: string | null
          status?: string
          total_price?: number
          updated_at?: string
          zone_id?: string | null
        }
        Update: {
          address?: string | null
          booking_date?: string
          booking_time?: string
          client_email?: string
          client_id?: string | null
          client_name?: string
          client_phone?: string
          client_record_id?: string | null
          created_at?: string
          delivery_fee?: number
          discount_amount?: number
          discount_at?: string | null
          discount_by?: string | null
          discount_type?: string
          discount_value?: number
          id?: string
          locale?: string
          location_type?: string
          notes?: string | null
          original_price?: number | null
          rejection_reason?: string | null
          service_id?: string | null
          staff_id?: string | null
          status?: string
          total_price?: number
          updated_at?: string
          zone_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bookings_client_record_id_fkey"
            columns: ["client_record_id"]
            isOneToOne: false
            referencedRelation: "client_records"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: false
            referencedRelation: "delivery_zones"
            referencedColumns: ["id"]
          },
        ]
      }
      client_records: {
        Row: {
          address: string | null
          allergies: string | null
          aroma_consent: boolean
          aroma_preference: string | null
          assigned_staff: string[] | null
          avoid_areas: string | null
          birth_date: string | null
          client_id: string | null
          consent_accepted: boolean
          consent_text: string | null
          created_at: string
          custom_fields: Json
          email: string
          emergency_name: string | null
          emergency_phone: string | null
          full_name: string
          goals: string | null
          health_conditions: Json
          id: string
          is_pregnant: boolean
          likes_essential_oils: boolean
          locale: string
          medications: string | null
          observations: string | null
          oil_allergies: string | null
          phone: string
          pregnancy_weeks: number | null
          pressure_preference: string | null
          profession: string | null
          signature_data: string | null
          signed_at: string | null
          status: string
          surgeries: string | null
          treatment_types: Json
          updated_at: string
          user_id: string | null
        }
        Insert: {
          address?: string | null
          allergies?: string | null
          aroma_consent?: boolean
          aroma_preference?: string | null
          assigned_staff?: string[] | null
          avoid_areas?: string | null
          birth_date?: string | null
          client_id?: string | null
          consent_accepted?: boolean
          consent_text?: string | null
          created_at?: string
          custom_fields?: Json
          email: string
          emergency_name?: string | null
          emergency_phone?: string | null
          full_name: string
          goals?: string | null
          health_conditions?: Json
          id?: string
          is_pregnant?: boolean
          likes_essential_oils?: boolean
          locale?: string
          medications?: string | null
          observations?: string | null
          oil_allergies?: string | null
          phone: string
          pregnancy_weeks?: number | null
          pressure_preference?: string | null
          profession?: string | null
          signature_data?: string | null
          signed_at?: string | null
          status?: string
          surgeries?: string | null
          treatment_types?: Json
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          address?: string | null
          allergies?: string | null
          aroma_consent?: boolean
          aroma_preference?: string | null
          assigned_staff?: string[] | null
          avoid_areas?: string | null
          birth_date?: string | null
          client_id?: string | null
          consent_accepted?: boolean
          consent_text?: string | null
          created_at?: string
          custom_fields?: Json
          email?: string
          emergency_name?: string | null
          emergency_phone?: string | null
          full_name?: string
          goals?: string | null
          health_conditions?: Json
          id?: string
          is_pregnant?: boolean
          likes_essential_oils?: boolean
          locale?: string
          medications?: string | null
          observations?: string | null
          oil_allergies?: string | null
          phone?: string
          pregnancy_weeks?: number | null
          pressure_preference?: string | null
          profession?: string | null
          signature_data?: string | null
          signed_at?: string | null
          status?: string
          surgeries?: string | null
          treatment_types?: Json
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      client_sessions: {
        Row: {
          booking_id: string | null
          created_at: string
          height: number | null
          id: string
          measurements: Json
          notes: string | null
          products_used: string | null
          record_id: string
          service_performed: string | null
          session_date: string
          staff_id: string | null
          staff_name: string | null
          updated_at: string
          weight: number | null
        }
        Insert: {
          booking_id?: string | null
          created_at?: string
          height?: number | null
          id?: string
          measurements?: Json
          notes?: string | null
          products_used?: string | null
          record_id: string
          service_performed?: string | null
          session_date?: string
          staff_id?: string | null
          staff_name?: string | null
          updated_at?: string
          weight?: number | null
        }
        Update: {
          booking_id?: string | null
          created_at?: string
          height?: number | null
          id?: string
          measurements?: Json
          notes?: string | null
          products_used?: string | null
          record_id?: string
          service_performed?: string | null
          session_date?: string
          staff_id?: string | null
          staff_name?: string | null
          updated_at?: string
          weight?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "client_sessions_record_id_fkey"
            columns: ["record_id"]
            isOneToOne: false
            referencedRelation: "client_records"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_zones: {
        Row: {
          base_fee: number
          created_at: string
          id: string
          is_active: boolean
          name: string
        }
        Insert: {
          base_fee?: number
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
        }
        Update: {
          base_fee?: number
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
        }
        Relationships: []
      }
      expenses: {
        Row: {
          amount: number
          category: string
          created_at: string
          description: string
          expense_date: string
          id: string
          notes: string | null
          updated_at: string
        }
        Insert: {
          amount?: number
          category?: string
          created_at?: string
          description: string
          expense_date?: string
          id?: string
          notes?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          category?: string
          created_at?: string
          description?: string
          expense_date?: string
          id?: string
          notes?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      order_items: {
        Row: {
          created_at: string
          id: string
          order_id: string
          product_id: string | null
          product_name: string
          quantity: number
          unit_price: number
        }
        Insert: {
          created_at?: string
          id?: string
          order_id: string
          product_id?: string | null
          product_name?: string
          quantity?: number
          unit_price?: number
        }
        Update: {
          created_at?: string
          id?: string
          order_id?: string
          product_id?: string | null
          product_name?: string
          quantity?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products_public"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          client_email: string
          client_id: string | null
          client_name: string
          client_phone: string
          created_at: string
          delivery_address: string | null
          delivery_method: string
          discount_amount: number
          discount_by: string | null
          id: string
          locale: string
          notes: string | null
          status: string
          total_amount: number
          updated_at: string
        }
        Insert: {
          client_email?: string
          client_id?: string | null
          client_name?: string
          client_phone?: string
          created_at?: string
          delivery_address?: string | null
          delivery_method?: string
          discount_amount?: number
          discount_by?: string | null
          id?: string
          locale?: string
          notes?: string | null
          status?: string
          total_amount?: number
          updated_at?: string
        }
        Update: {
          client_email?: string
          client_id?: string | null
          client_name?: string
          client_phone?: string
          created_at?: string
          delivery_address?: string | null
          delivery_method?: string
          discount_amount?: number
          discount_by?: string | null
          id?: string
          locale?: string
          notes?: string | null
          status?: string
          total_amount?: number
          updated_at?: string
        }
        Relationships: []
      }
      pdv_logs: {
        Row: {
          action: string
          created_at: string
          details: Json
          id: string
          related_id: string | null
          user_email: string
          user_id: string
          user_name: string
        }
        Insert: {
          action: string
          created_at?: string
          details?: Json
          id?: string
          related_id?: string | null
          user_email?: string
          user_id: string
          user_name?: string
        }
        Update: {
          action?: string
          created_at?: string
          details?: Json
          id?: string
          related_id?: string | null
          user_email?: string
          user_id?: string
          user_name?: string
        }
        Relationships: []
      }
      pdv_sessions: {
        Row: {
          closed_at: string | null
          closed_by_name: string | null
          closed_by_user_id: string | null
          closing_amount: number | null
          created_at: string
          details: Json
          id: string
          notes: string | null
          opened_at: string
          opening_amount: number
          session_token: string
          status: string
          user_email: string
          user_id: string
          user_name: string
        }
        Insert: {
          closed_at?: string | null
          closed_by_name?: string | null
          closed_by_user_id?: string | null
          closing_amount?: number | null
          created_at?: string
          details?: Json
          id?: string
          notes?: string | null
          opened_at?: string
          opening_amount?: number
          session_token?: string
          status?: string
          user_email?: string
          user_id: string
          user_name?: string
        }
        Update: {
          closed_at?: string | null
          closed_by_name?: string | null
          closed_by_user_id?: string | null
          closing_amount?: number | null
          created_at?: string
          details?: Json
          id?: string
          notes?: string | null
          opened_at?: string
          opening_amount?: number
          session_token?: string
          status?: string
          user_email?: string
          user_id?: string
          user_name?: string
        }
        Relationships: []
      }
      products: {
        Row: {
          cost_price: number
          created_at: string
          description: string | null
          id: string
          image_url: string | null
          is_active: boolean
          is_promotional: boolean
          iva_rate: number
          name: string
          price: number
          promotional_price: number
          stock: number
          updated_at: string
        }
        Insert: {
          cost_price?: number
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          is_promotional?: boolean
          iva_rate?: number
          name: string
          price?: number
          promotional_price?: number
          stock?: number
          updated_at?: string
        }
        Update: {
          cost_price?: number
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          is_promotional?: boolean
          iva_rate?: number
          name?: string
          price?: number
          promotional_price?: number
          stock?: number
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string
          gender: string | null
          id: string
          phone: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          full_name?: string
          gender?: string | null
          id?: string
          phone?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          full_name?: string
          gender?: string | null
          id?: string
          phone?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      scheduled_notifications: {
        Row: {
          booking_id: string | null
          created_at: string
          error: string | null
          id: string
          payload: Json
          send_at: string
          sent_at: string | null
          status: string
        }
        Insert: {
          booking_id?: string | null
          created_at?: string
          error?: string | null
          id?: string
          payload?: Json
          send_at: string
          sent_at?: string | null
          status: string
        }
        Update: {
          booking_id?: string | null
          created_at?: string
          error?: string | null
          id?: string
          payload?: Json
          send_at?: string
          sent_at?: string | null
          status?: string
        }
        Relationships: []
      }
      service_package_items: {
        Row: {
          created_at: string
          id: string
          package_id: string
          service_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          package_id: string
          service_id: string
        }
        Update: {
          created_at?: string
          id?: string
          package_id?: string
          service_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "service_package_items_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "service_packages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_package_items_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      service_packages: {
        Row: {
          created_at: string
          description: string | null
          discount_type: string
          discount_value: number
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          discount_type?: string
          discount_value?: number
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          discount_type?: string
          discount_value?: number
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      services: {
        Row: {
          available_at_home: boolean
          available_at_studio: boolean
          category: string | null
          created_at: string
          description: string | null
          duration_minutes: number
          id: string
          image_url: string | null
          is_active: boolean
          name: string
          price: number
          updated_at: string
        }
        Insert: {
          available_at_home?: boolean
          available_at_studio?: boolean
          category?: string | null
          created_at?: string
          description?: string | null
          duration_minutes?: number
          id?: string
          image_url?: string | null
          is_active?: boolean
          name: string
          price?: number
          updated_at?: string
        }
        Update: {
          available_at_home?: boolean
          available_at_studio?: boolean
          category?: string | null
          created_at?: string
          description?: string | null
          duration_minutes?: number
          id?: string
          image_url?: string | null
          is_active?: boolean
          name?: string
          price?: number
          updated_at?: string
        }
        Relationships: []
      }
      staff: {
        Row: {
          access_role: string
          access_status: string
          approved_at: string | null
          approved_by: string | null
          bio: string | null
          certificates: Json
          created_at: string
          email: string | null
          id: string
          is_active: boolean
          name: string
          notes: string | null
          permissions: Json
          phone: string | null
          photo_url: string | null
          specialties: string | null
          updated_at: string
          user_id: string | null
          whatsapp: string | null
          working_hours: Json
        }
        Insert: {
          access_role?: string
          access_status?: string
          approved_at?: string | null
          approved_by?: string | null
          bio?: string | null
          certificates?: Json
          created_at?: string
          email?: string | null
          id?: string
          is_active?: boolean
          name: string
          notes?: string | null
          permissions?: Json
          phone?: string | null
          photo_url?: string | null
          specialties?: string | null
          updated_at?: string
          user_id?: string | null
          whatsapp?: string | null
          working_hours?: Json
        }
        Update: {
          access_role?: string
          access_status?: string
          approved_at?: string | null
          approved_by?: string | null
          bio?: string | null
          certificates?: Json
          created_at?: string
          email?: string | null
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          permissions?: Json
          phone?: string | null
          photo_url?: string | null
          specialties?: string | null
          updated_at?: string
          user_id?: string | null
          whatsapp?: string | null
          working_hours?: Json
        }
        Relationships: []
      }
      staff_payments: {
        Row: {
          amount: number
          booking_id: string | null
          created_at: string
          description: string
          id: string
          notes: string | null
          payment_date: string
          payment_method: string
          staff_id: string
          updated_at: string
        }
        Insert: {
          amount?: number
          booking_id?: string | null
          created_at?: string
          description?: string
          id?: string
          notes?: string | null
          payment_date?: string
          payment_method?: string
          staff_id: string
          updated_at?: string
        }
        Update: {
          amount?: number
          booking_id?: string | null
          created_at?: string
          description?: string
          id?: string
          notes?: string | null
          payment_date?: string
          payment_method?: string
          staff_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_payments_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_payments_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_payments_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_public"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_services: {
        Row: {
          created_at: string
          id: string
          service_id: string
          staff_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          service_id: string
          staff_id: string
        }
        Update: {
          created_at?: string
          id?: string
          service_id?: string
          staff_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_services_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_services_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_services_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_public"
            referencedColumns: ["id"]
          },
        ]
      }
      testimonials: {
        Row: {
          client_name: string
          content: string
          created_at: string
          id: string
          is_visible: boolean
          rating: number
        }
        Insert: {
          client_name: string
          content: string
          created_at?: string
          id?: string
          is_visible?: boolean
          rating?: number
        }
        Update: {
          client_name?: string
          content?: string
          created_at?: string
          id?: string
          is_visible?: boolean
          rating?: number
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      products_public: {
        Row: {
          created_at: string | null
          description: string | null
          id: string | null
          image_url: string | null
          is_active: boolean | null
          is_promotional: boolean | null
          name: string | null
          price: number | null
          promotional_price: number | null
          stock: number | null
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          id?: string | null
          image_url?: string | null
          is_active?: boolean | null
          is_promotional?: boolean | null
          name?: string | null
          price?: number | null
          promotional_price?: number | null
          stock?: number | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          id?: string | null
          image_url?: string | null
          is_active?: boolean | null
          is_promotional?: boolean | null
          name?: string | null
          price?: number | null
          promotional_price?: number | null
          stock?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      staff_public: {
        Row: {
          id: string | null
          is_active: boolean | null
          name: string | null
          specialties: string | null
          working_hours: Json | null
        }
        Insert: {
          id?: string | null
          is_active?: boolean | null
          name?: string | null
          specialties?: string | null
          working_hours?: Json | null
        }
        Update: {
          id?: string | null
          is_active?: boolean | null
          name?: string | null
          specialties?: string | null
          working_hours?: Json | null
        }
        Relationships: []
      }
    }
    Functions: {
      admin_update_user_password: {
        Args: { new_password: string; target_email: string }
        Returns: Json
      }
      check_client_exists: {
        Args: { p_email: string; p_phone: string }
        Returns: boolean
      }
      get_booked_slots: {
        Args: { p_date: string; p_staff_id?: string }
        Returns: string[]
      }
      get_client_prefill: {
        Args: { p_email: string; p_phone: string }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_approved_staff: { Args: { _user_id: string }; Returns: boolean }
      link_client_account: { Args: never; Returns: undefined }
      staff_has_permission: {
        Args: { _perm: string; _user_id: string }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
      app_role: ["admin", "moderator", "user"],
    },
  },
} as const
