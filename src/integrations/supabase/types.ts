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
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      payment_gateway_charges: {
        Row: {
          amount_cents: number
          checkout_key: string
          created_at: string
          expires_at: string
          gateway: string
          id: string
          paid_at: string | null
          status: string
          transaction_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          checkout_key: string
          created_at?: string
          expires_at: string
          gateway: string
          id?: string
          paid_at?: string | null
          status?: string
          transaction_id: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          checkout_key?: string
          created_at?: string
          expires_at?: string
          gateway?: string
          id?: string
          paid_at?: string | null
          status?: string
          transaction_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      payment_gateway_settings: {
        Row: {
          checkout_key: string
          created_at: string
          gateway: string
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          checkout_key: string
          created_at?: string
          gateway?: string
          id?: string
          updated_at?: string
        }
        Update: {
          checkout_key?: string
          created_at?: string
          gateway?: string
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      pix_rate_limit_charges: {
        Row: {
          created_at: string
          id: string
          ip_hash: string | null
          kind: string
          paid_at: string | null
          status: string
          transaction_id: string | null
          updated_at: string
          visitor_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          ip_hash?: string | null
          kind: string
          paid_at?: string | null
          status?: string
          transaction_id?: string | null
          updated_at?: string
          visitor_hash: string
        }
        Update: {
          created_at?: string
          id?: string
          ip_hash?: string | null
          kind?: string
          paid_at?: string | null
          status?: string
          transaction_id?: string | null
          updated_at?: string
          visitor_hash?: string
        }
        Relationships: []
      }
      pix_rate_limit_resets: {
        Row: {
          created_at: string
          id: string
          key_hash: string
          key_type: string
          previous_count: number
          transaction_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          key_hash: string
          key_type: string
          previous_count: number
          transaction_id: string
        }
        Update: {
          created_at?: string
          id?: string
          key_hash?: string
          key_type?: string
          previous_count?: number
          transaction_id?: string
        }
        Relationships: []
      }
      pix_rate_limits: {
        Row: {
          created_at: string
          generated_count: number
          id: string
          key_hash: string
          key_type: string
          last_generated_at: string | null
          last_paid_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          generated_count?: number
          id?: string
          key_hash: string
          key_type: string
          last_generated_at?: string | null
          last_paid_at?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          generated_count?: number
          id?: string
          key_hash?: string
          key_type?: string
          last_generated_at?: string | null
          last_paid_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      utmify_orders: {
        Row: {
          created_at: string
          id: string
          order_payload: NonNullable<Json>
          paid_reported_at: string | null
          transaction_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          order_payload: NonNullable<Json>
          paid_reported_at?: string | null
          transaction_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          order_payload?: NonNullable<Json>
          paid_reported_at?: string | null
          transaction_id?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      pix_rate_limit_confirm_paid: {
        Args: { p_paid_at: string; p_transaction_id: string }
        Returns: boolean
      }
      pix_rate_limit_release: {
        Args: { p_charge_id: string }
        Returns: boolean
      }
      pix_rate_limit_reserve: {
        Args: {
          p_ip_hash: string
          p_kind: string
          p_limit: number
          p_visitor_hash: string
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
