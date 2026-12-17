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
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      _import_staging: {
        Row: {
          payload: NonNullable<Json>
          seq: number
          tbl: string
        }
        ComputedFields: never
        Insert: {
          payload: NonNullable<Json>
          seq: number
          tbl: string
        }
        Update: {
          payload?: NonNullable<Json>
          seq?: number
          tbl?: string
        }
        Relationships: []
      }
      access_parity_snapshots: {
        Row: {
          action: string | null
          granted: boolean
          id: number
          kind: string
          label: string
          module: string | null
          patient_id: string | null
          resource: string | null
          taken_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action?: string | null
          granted: boolean
          id?: number
          kind: string
          label: string
          module?: string | null
          patient_id?: string | null
          resource?: string | null
          taken_at?: string
          user_id: string
        }
        Update: {
          action?: string | null
          granted?: boolean
          id?: number
          kind?: string
          label?: string
          module?: string | null
          patient_id?: string | null
          resource?: string | null
          taken_at?: string
          user_id?: string
        }
        Relationships: []
      }
      active_sessions: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          last_seen_at: string
          session_id: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string
          id?: string
          last_seen_at?: string
          session_id: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          last_seen_at?: string
          session_id?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      agent_alerts: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          agent_run_id: string | null
          alert_type: string
          assignee_user_id: string | null
          created_at: string
          id: string
          ref_id: string | null
          ref_table: string | null
          role_scope: string | null
          severity: string
          status: string
          summary: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          agent_run_id?: string | null
          alert_type: string
          assignee_user_id?: string | null
          created_at?: string
          id?: string
          ref_id?: string | null
          ref_table?: string | null
          role_scope?: string | null
          severity?: string
          status?: string
          summary: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          agent_run_id?: string | null
          alert_type?: string
          assignee_user_id?: string | null
          created_at?: string
          id?: string
          ref_id?: string | null
          ref_table?: string | null
          role_scope?: string | null
          severity?: string
          status?: string
          summary?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_alerts_agent_run_id_fkey"
            columns: ["agent_run_id"]
            isOneToOne: false
            referencedRelation: "agent_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_runs: {
        Row: {
          completed_at: string | null
          created_at: string
          created_by: string | null
          error: string | null
          id: string
          input_ref: Json | null
          intent: string
          output_ref: Json | null
          role_context: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          error?: string | null
          id?: string
          input_ref?: Json | null
          intent: string
          output_ref?: Json | null
          role_context?: string | null
          status?: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          error?: string | null
          id?: string
          input_ref?: Json | null
          intent?: string
          output_ref?: Json | null
          role_context?: string | null
          status?: string
        }
        Relationships: []
      }
      ai_cache: {
        Row: {
          cache_key: string
          created_at: string
          expires_at: string
          hit_count: number
          last_hit_at: string | null
          model: string
          response: NonNullable<Json>
          tokens: number
        }
        ComputedFields: never
        Insert: {
          cache_key: string
          created_at?: string
          expires_at?: string
          hit_count?: number
          last_hit_at?: string | null
          model: string
          response: NonNullable<Json>
          tokens?: number
        }
        Update: {
          cache_key?: string
          created_at?: string
          expires_at?: string
          hit_count?: number
          last_hit_at?: string | null
          model?: string
          response?: NonNullable<Json>
          tokens?: number
        }
        Relationships: []
      }
      ai_usage: {
        Row: {
          call_count: number
          cost_cents: number
          created_at: string
          day: string
          function_name: string
          id: string
          input_tokens: number
          model: string
          output_tokens: number
          total_tokens: number
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          call_count?: number
          cost_cents?: number
          created_at?: string
          day?: string
          function_name: string
          id?: string
          input_tokens?: number
          model: string
          output_tokens?: number
          total_tokens?: number
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          call_count?: number
          cost_cents?: number
          created_at?: string
          day?: string
          function_name?: string
          id?: string
          input_tokens?: number
          model?: string
          output_tokens?: number
          total_tokens?: number
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      ai_usage_caps: {
        Row: {
          created_at: string
          daily_cost_cents_cap: number | null
          daily_token_cap: number
          enabled: boolean
          id: string
          notes: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          daily_cost_cents_cap?: number | null
          daily_token_cap?: number
          enabled?: boolean
          id?: string
          notes?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          daily_cost_cents_cap?: number | null
          daily_token_cap?: number
          enabled?: boolean
          id?: string
          notes?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      aligner_changes: {
        Row: {
          aligner_number: number
          confirmed_at: string | null
          confirmed_via: string | null
          created_at: string
          due_date: string
          email_sent_at: string | null
          id: string
          notes: string | null
          overdue_alert_sent_at: string | null
          photo_url: string | null
          treatment_id: string
        }
        ComputedFields: never
        Insert: {
          aligner_number: number
          confirmed_at?: string | null
          confirmed_via?: string | null
          created_at?: string
          due_date: string
          email_sent_at?: string | null
          id?: string
          notes?: string | null
          overdue_alert_sent_at?: string | null
          photo_url?: string | null
          treatment_id: string
        }
        Update: {
          aligner_number?: number
          confirmed_at?: string | null
          confirmed_via?: string | null
          created_at?: string
          due_date?: string
          email_sent_at?: string | null
          id?: string
          notes?: string | null
          overdue_alert_sent_at?: string | null
          photo_url?: string | null
          treatment_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "aligner_changes_treatment_id_fkey"
            columns: ["treatment_id"]
            isOneToOne: false
            referencedRelation: "aligner_treatments"
            referencedColumns: ["id"]
          },
        ]
      }
      aligner_confirm_tokens: {
        Row: {
          aligner_number: number
          created_at: string
          expires_at: string
          token: string
          treatment_id: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          aligner_number: number
          created_at?: string
          expires_at?: string
          token?: string
          treatment_id: string
          used_at?: string | null
        }
        Update: {
          aligner_number?: number
          created_at?: string
          expires_at?: string
          token?: string
          treatment_id?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "aligner_confirm_tokens_treatment_id_fkey"
            columns: ["treatment_id"]
            isOneToOne: false
            referencedRelation: "aligner_treatments"
            referencedColumns: ["id"]
          },
        ]
      }
      aligner_lots: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          approval_requested_at: string | null
          approval_requested_by: string | null
          approval_required: boolean
          approved_at: string | null
          approved_by: string | null
          arch: string
          created_at: string
          created_by: string | null
          delivered_at: string | null
          device_type: string
          eta_delivery_date: string | null
          eta_ship_date: string | null
          external_vendor_email: string | null
          external_vendor_message_id: string | null
          external_vendor_name: string | null
          from_aligner: number
          handed_over_at: string | null
          handed_over_by: string | null
          id: string
          lot_number: number
          notes: string | null
          patient_id: string
          production_job_id: string | null
          shipment_id: string | null
          shipped_at: string | null
          status: string
          to_aligner: number
          treatment_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          approval_requested_at?: string | null
          approval_requested_by?: string | null
          approval_required?: boolean
          approved_at?: string | null
          approved_by?: string | null
          arch: string
          created_at?: string
          created_by?: string | null
          delivered_at?: string | null
          device_type?: string
          eta_delivery_date?: string | null
          eta_ship_date?: string | null
          external_vendor_email?: string | null
          external_vendor_message_id?: string | null
          external_vendor_name?: string | null
          from_aligner: number
          handed_over_at?: string | null
          handed_over_by?: string | null
          id?: string
          lot_number: number
          notes?: string | null
          patient_id: string
          production_job_id?: string | null
          shipment_id?: string | null
          shipped_at?: string | null
          status?: string
          to_aligner: number
          treatment_id: string
          updated_at?: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          approval_requested_at?: string | null
          approval_requested_by?: string | null
          approval_required?: boolean
          approved_at?: string | null
          approved_by?: string | null
          arch?: string
          created_at?: string
          created_by?: string | null
          delivered_at?: string | null
          device_type?: string
          eta_delivery_date?: string | null
          eta_ship_date?: string | null
          external_vendor_email?: string | null
          external_vendor_message_id?: string | null
          external_vendor_name?: string | null
          from_aligner?: number
          handed_over_at?: string | null
          handed_over_by?: string | null
          id?: string
          lot_number?: number
          notes?: string | null
          patient_id?: string
          production_job_id?: string | null
          shipment_id?: string | null
          shipped_at?: string | null
          status?: string
          to_aligner?: number
          treatment_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "aligner_lots_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aligner_lots_production_job_id_fkey"
            columns: ["production_job_id"]
            isOneToOne: false
            referencedRelation: "production_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aligner_lots_shipment_id_fkey"
            columns: ["shipment_id"]
            isOneToOne: false
            referencedRelation: "shipments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aligner_lots_treatment_id_fkey"
            columns: ["treatment_id"]
            isOneToOne: false
            referencedRelation: "aligner_treatments"
            referencedColumns: ["id"]
          },
        ]
      }
      aligner_progress_photos: {
        Row: {
          arch: string | null
          caption: string | null
          created_at: string
          file_url: string | null
          id: string
          patient_id: string
          source: string
          stage_no: number | null
          storage_path: string | null
          treatment_id: string | null
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          arch?: string | null
          caption?: string | null
          created_at?: string
          file_url?: string | null
          id?: string
          patient_id: string
          source?: string
          stage_no?: number | null
          storage_path?: string | null
          treatment_id?: string | null
          uploaded_by?: string | null
        }
        Update: {
          arch?: string | null
          caption?: string | null
          created_at?: string
          file_url?: string | null
          id?: string
          patient_id?: string
          source?: string
          stage_no?: number | null
          storage_path?: string | null
          treatment_id?: string | null
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "aligner_progress_photos_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aligner_progress_photos_treatment_id_fkey"
            columns: ["treatment_id"]
            isOneToOne: false
            referencedRelation: "aligner_treatments"
            referencedColumns: ["id"]
          },
        ]
      }
      aligner_treatments: {
        Row: {
          arch: string
          assigned_designer_id: string | null
          created_at: string
          created_by: string | null
          current_aligner_number: number
          days_per_aligner: number
          id: string
          notes: string | null
          notify_doctor: boolean
          notify_patient: boolean
          patient_id: string
          plan_id: string | null
          primary_doctor_id: string | null
          secondary_user_ids: NonNullable<Json>
          source: string
          start_date: string
          status: string
          superseded_by: string | null
          superseded_from: string | null
          total_aligners: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          arch: string
          assigned_designer_id?: string | null
          created_at?: string
          created_by?: string | null
          current_aligner_number?: number
          days_per_aligner?: number
          id?: string
          notes?: string | null
          notify_doctor?: boolean
          notify_patient?: boolean
          patient_id: string
          plan_id?: string | null
          primary_doctor_id?: string | null
          secondary_user_ids?: NonNullable<Json>
          source?: string
          start_date: string
          status?: string
          superseded_by?: string | null
          superseded_from?: string | null
          total_aligners: number
          updated_at?: string
        }
        Update: {
          arch?: string
          assigned_designer_id?: string | null
          created_at?: string
          created_by?: string | null
          current_aligner_number?: number
          days_per_aligner?: number
          id?: string
          notes?: string | null
          notify_doctor?: boolean
          notify_patient?: boolean
          patient_id?: string
          plan_id?: string | null
          primary_doctor_id?: string | null
          secondary_user_ids?: NonNullable<Json>
          source?: string
          start_date?: string
          status?: string
          superseded_by?: string | null
          superseded_from?: string | null
          total_aligners?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "aligner_treatments_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aligner_treatments_superseded_by_fkey"
            columns: ["superseded_by"]
            isOneToOne: false
            referencedRelation: "aligner_treatments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "aligner_treatments_superseded_from_fkey"
            columns: ["superseded_from"]
            isOneToOne: false
            referencedRelation: "aligner_treatments"
            referencedColumns: ["id"]
          },
        ]
      }
      app_feature_flags: {
        Row: {
          description: string | null
          enabled: boolean
          name: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          enabled?: boolean
          name: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          description?: string | null
          enabled?: boolean
          name?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          key: string
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      appointment_change_requests: {
        Row: {
          appointment_id: string
          counter_end: string | null
          counter_start: string | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          proposed_end: string | null
          proposed_start: string | null
          reason: string
          request_type: string
          requested_by: string | null
          requester_kind: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          appointment_id: string
          counter_end?: string | null
          counter_start?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          proposed_end?: string | null
          proposed_start?: string | null
          reason: string
          request_type: string
          requested_by?: string | null
          requester_kind?: string
          status?: string
          updated_at?: string
        }
        Update: {
          appointment_id?: string
          counter_end?: string | null
          counter_start?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          proposed_end?: string | null
          proposed_start?: string | null
          reason?: string
          request_type?: string
          requested_by?: string | null
          requester_kind?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "appointment_change_requests_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "appointments"
            referencedColumns: ["id"]
          },
        ]
      }
      appointments: {
        Row: {
          appointment_date: string
          checked_in_at: string | null
          checked_in_by: string | null
          created_at: string | null
          created_by: string | null
          doctor_entity_id: string | null
          duration_minutes: number | null
          end_time: string | null
          id: string
          is_deleted: boolean | null
          notes: string | null
          patient_id: string
          procedure_ids: Json | null
          provider_id: string
          provider_name: string | null
          room: string | null
          start_time: string
          status: string | null
          treatment_option_id: string | null
          treatment_plan_id: string | null
          type: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          appointment_date: string
          checked_in_at?: string | null
          checked_in_by?: string | null
          created_at?: string | null
          created_by?: string | null
          doctor_entity_id?: string | null
          duration_minutes?: number | null
          end_time?: string | null
          id?: string
          is_deleted?: boolean | null
          notes?: string | null
          patient_id: string
          procedure_ids?: Json | null
          provider_id: string
          provider_name?: string | null
          room?: string | null
          start_time: string
          status?: string | null
          treatment_option_id?: string | null
          treatment_plan_id?: string | null
          type?: string | null
          updated_at?: string | null
        }
        Update: {
          appointment_date?: string
          checked_in_at?: string | null
          checked_in_by?: string | null
          created_at?: string | null
          created_by?: string | null
          doctor_entity_id?: string | null
          duration_minutes?: number | null
          end_time?: string | null
          id?: string
          is_deleted?: boolean | null
          notes?: string | null
          patient_id?: string
          procedure_ids?: Json | null
          provider_id?: string
          provider_name?: string | null
          room?: string | null
          start_time?: string
          status?: string | null
          treatment_option_id?: string | null
          treatment_plan_id?: string | null
          type?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "appointments_doctor_entity_id_fkey"
            columns: ["doctor_entity_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      asset_access_policies: {
        Row: {
          created_at: string
          download_others: boolean
          download_own: boolean
          force_watermark_on_download: boolean
          id: string
          notes: string | null
          scope: string
          scope_id: string
          updated_at: string
          view_others: boolean
          view_own: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          download_others?: boolean
          download_own?: boolean
          force_watermark_on_download?: boolean
          id?: string
          notes?: string | null
          scope: string
          scope_id: string
          updated_at?: string
          view_others?: boolean
          view_own?: boolean
        }
        Update: {
          created_at?: string
          download_others?: boolean
          download_own?: boolean
          force_watermark_on_download?: boolean
          id?: string
          notes?: string | null
          scope?: string
          scope_id?: string
          updated_at?: string
          view_others?: boolean
          view_own?: boolean
        }
        Relationships: []
      }
      asset_links: {
        Row: {
          asset_id: string
          created_at: string
          created_by: string | null
          id: string
          related_id: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          related_id: string
        }
        Update: {
          asset_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          related_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "asset_links_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      assets: {
        Row: {
          case_id: string | null
          category: string | null
          created_at: string
          display_id: string | null
          file_size: number | null
          file_type: string | null
          file_url: string
          id: string
          is_deleted: boolean | null
          is_downloadable: boolean | null
          is_thumbnail: boolean
          is_viewable: boolean | null
          original_name: string | null
          related_id: string | null
          tags: string[] | null
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          case_id?: string | null
          category?: string | null
          created_at?: string
          display_id?: string | null
          file_size?: number | null
          file_type?: string | null
          file_url: string
          id?: string
          is_deleted?: boolean | null
          is_downloadable?: boolean | null
          is_thumbnail?: boolean
          is_viewable?: boolean | null
          original_name?: string | null
          related_id?: string | null
          tags?: string[] | null
          uploaded_by?: string | null
        }
        Update: {
          case_id?: string | null
          category?: string | null
          created_at?: string
          display_id?: string | null
          file_size?: number | null
          file_type?: string | null
          file_url?: string
          id?: string
          is_deleted?: boolean | null
          is_downloadable?: boolean | null
          is_thumbnail?: boolean
          is_viewable?: boolean | null
          original_name?: string | null
          related_id?: string | null
          tags?: string[] | null
          uploaded_by?: string | null
        }
        Relationships: []
      }
      audit_logs: {
        Row: {
          action: string
          actor_type: string
          agent_run_id: string | null
          created_at: string
          details: string | null
          device_session_id: string | null
          id: string
          impersonated_user_id: string | null
          impersonation_session_id: string | null
          is_archived: boolean | null
          new_value: string | null
          old_value: string | null
          severity: string | null
          target_id: string
          target_name: string | null
          target_type: string
          user_id: string
          user_name: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_type?: string
          agent_run_id?: string | null
          created_at?: string
          details?: string | null
          device_session_id?: string | null
          id?: string
          impersonated_user_id?: string | null
          impersonation_session_id?: string | null
          is_archived?: boolean | null
          new_value?: string | null
          old_value?: string | null
          severity?: string | null
          target_id: string
          target_name?: string | null
          target_type: string
          user_id: string
          user_name?: string | null
        }
        Update: {
          action?: string
          actor_type?: string
          agent_run_id?: string | null
          created_at?: string
          details?: string | null
          device_session_id?: string | null
          id?: string
          impersonated_user_id?: string | null
          impersonation_session_id?: string | null
          is_archived?: boolean | null
          new_value?: string | null
          old_value?: string | null
          severity?: string | null
          target_id?: string
          target_name?: string | null
          target_type?: string
          user_id?: string
          user_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_agent_run_id_fkey"
            columns: ["agent_run_id"]
            isOneToOne: false
            referencedRelation: "agent_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      availability_blocks: {
        Row: {
          created_at: string
          created_by: string | null
          ends_at: string
          id: string
          provider_user_id: string
          reason: string | null
          recurrence: Json | null
          starts_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          ends_at: string
          id?: string
          provider_user_id: string
          reason?: string | null
          recurrence?: Json | null
          starts_at: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          ends_at?: string
          id?: string
          provider_user_id?: string
          reason?: string | null
          recurrence?: Json | null
          starts_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      booking_link_settings: {
        Row: {
          day_end_minute: number
          day_start_minute: number
          default_ttl_minutes: number
          horizon_days: number
          id: boolean
          lead_time_minutes: number
          slot_minutes: number
          timezone: string
          updated_at: string
          updated_by: string | null
          weekdays: number[]
        }
        ComputedFields: never
        Insert: {
          day_end_minute?: number
          day_start_minute?: number
          default_ttl_minutes?: number
          horizon_days?: number
          id?: boolean
          lead_time_minutes?: number
          slot_minutes?: number
          timezone?: string
          updated_at?: string
          updated_by?: string | null
          weekdays?: number[]
        }
        Update: {
          day_end_minute?: number
          day_start_minute?: number
          default_ttl_minutes?: number
          horizon_days?: number
          id?: boolean
          lead_time_minutes?: number
          slot_minutes?: number
          timezone?: string
          updated_at?: string
          updated_by?: string | null
          weekdays?: number[]
        }
        Relationships: []
      }
      booking_links: {
        Row: {
          created_at: string
          created_by: string
          expires_at: string
          id: string
          max_uses: number
          parent_companion_token_hash: string | null
          patient_id: string | null
          pin_hash: string | null
          provider_user_id: string
          purpose: string | null
          revoked_at: string | null
          revoked_by: string | null
          revoked_reason: string | null
          scope: string
          token_hash: string
          token_prefix: string
          used_count: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          expires_at: string
          id?: string
          max_uses?: number
          parent_companion_token_hash?: string | null
          patient_id?: string | null
          pin_hash?: string | null
          provider_user_id: string
          purpose?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          revoked_reason?: string | null
          scope?: string
          token_hash: string
          token_prefix: string
          used_count?: number
        }
        Update: {
          created_at?: string
          created_by?: string
          expires_at?: string
          id?: string
          max_uses?: number
          parent_companion_token_hash?: string | null
          patient_id?: string | null
          pin_hash?: string | null
          provider_user_id?: string
          purpose?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          revoked_reason?: string | null
          scope?: string
          token_hash?: string
          token_prefix?: string
          used_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "booking_links_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_requests: {
        Row: {
          appointment_id: string | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          ip: string | null
          link_id: string
          notes: string | null
          requested_end: string
          requested_start: string
          requester_email: string | null
          requester_name: string
          requester_phone: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          appointment_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          ip?: string | null
          link_id: string
          notes?: string | null
          requested_end: string
          requested_start: string
          requester_email?: string | null
          requester_name: string
          requester_phone?: string | null
          status?: string
        }
        Update: {
          appointment_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          ip?: string | null
          link_id?: string
          notes?: string | null
          requested_end?: string
          requested_start?: string
          requester_email?: string | null
          requester_name?: string
          requester_phone?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_requests_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_requests_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "booking_links"
            referencedColumns: ["id"]
          },
        ]
      }
      branding_settings: {
        Row: {
          allow_companion_download: boolean
          id: string
          logo_url: string | null
          scope: string
          updated_at: string
          updated_by: string | null
          watermark_opacity: number
          watermark_position: string
          watermark_text: string | null
        }
        ComputedFields: never
        Insert: {
          allow_companion_download?: boolean
          id?: string
          logo_url?: string | null
          scope?: string
          updated_at?: string
          updated_by?: string | null
          watermark_opacity?: number
          watermark_position?: string
          watermark_text?: string | null
        }
        Update: {
          allow_companion_download?: boolean
          id?: string
          logo_url?: string | null
          scope?: string
          updated_at?: string
          updated_by?: string | null
          watermark_opacity?: number
          watermark_position?: string
          watermark_text?: string | null
        }
        Relationships: []
      }
      case_request_items: {
        Row: {
          arch_scope: string | null
          attachments: NonNullable<Json>
          case_request_id: string
          created_at: string
          id: string
          inventory_item_id: string | null
          item_code: string | null
          item_name: string
          linked_invoice_id: string | null
          linked_invoice_line_id: string | null
          linked_invoice_line_idx: number | null
          linked_phase_id: string | null
          notes: string | null
          parameters: NonNullable<Json>
          preset_id: string | null
          preset_tags: NonNullable<Json>
          qty: number
          rate: number
          sort_order: number
          tooth_selection: NonNullable<Json>
          unit: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          arch_scope?: string | null
          attachments?: NonNullable<Json>
          case_request_id: string
          created_at?: string
          id?: string
          inventory_item_id?: string | null
          item_code?: string | null
          item_name: string
          linked_invoice_id?: string | null
          linked_invoice_line_id?: string | null
          linked_invoice_line_idx?: number | null
          linked_phase_id?: string | null
          notes?: string | null
          parameters?: NonNullable<Json>
          preset_id?: string | null
          preset_tags?: NonNullable<Json>
          qty?: number
          rate?: number
          sort_order?: number
          tooth_selection?: NonNullable<Json>
          unit?: string | null
          updated_at?: string
        }
        Update: {
          arch_scope?: string | null
          attachments?: NonNullable<Json>
          case_request_id?: string
          created_at?: string
          id?: string
          inventory_item_id?: string | null
          item_code?: string | null
          item_name?: string
          linked_invoice_id?: string | null
          linked_invoice_line_id?: string | null
          linked_invoice_line_idx?: number | null
          linked_phase_id?: string | null
          notes?: string | null
          parameters?: NonNullable<Json>
          preset_id?: string | null
          preset_tags?: NonNullable<Json>
          qty?: number
          rate?: number
          sort_order?: number
          tooth_selection?: NonNullable<Json>
          unit?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "case_request_items_case_request_id_fkey"
            columns: ["case_request_id"]
            isOneToOne: false
            referencedRelation: "case_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "case_request_items_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "case_request_items_preset_id_fkey"
            columns: ["preset_id"]
            isOneToOne: false
            referencedRelation: "presets"
            referencedColumns: ["id"]
          },
        ]
      }
      case_requests: {
        Row: {
          attachments: Json | null
          clinic_id: string | null
          clinic_name: string | null
          company_id: string | null
          converted_at: string | null
          created_at: string
          display_id: string | null
          doctor_id: string | null
          doctor_name: string | null
          dynamic_data: Json | null
          history: Json | null
          id: string
          is_deleted: boolean | null
          is_submitted: boolean | null
          lab_id: string | null
          lab_name: string | null
          notes: string | null
          patient_age: number | null
          patient_id: string | null
          patient_name: string
          patient_sex: string | null
          remarks: Json | null
          request_items: Json | null
          request_name: string | null
          request_type: string
          status: string
          updated_at: string
          user_id: string
          work_order_type: string | null
        }
        ComputedFields: never
        Insert: {
          attachments?: Json | null
          clinic_id?: string | null
          clinic_name?: string | null
          company_id?: string | null
          converted_at?: string | null
          created_at?: string
          display_id?: string | null
          doctor_id?: string | null
          doctor_name?: string | null
          dynamic_data?: Json | null
          history?: Json | null
          id?: string
          is_deleted?: boolean | null
          is_submitted?: boolean | null
          lab_id?: string | null
          lab_name?: string | null
          notes?: string | null
          patient_age?: number | null
          patient_id?: string | null
          patient_name: string
          patient_sex?: string | null
          remarks?: Json | null
          request_items?: Json | null
          request_name?: string | null
          request_type?: string
          status?: string
          updated_at?: string
          user_id: string
          work_order_type?: string | null
        }
        Update: {
          attachments?: Json | null
          clinic_id?: string | null
          clinic_name?: string | null
          company_id?: string | null
          converted_at?: string | null
          created_at?: string
          display_id?: string | null
          doctor_id?: string | null
          doctor_name?: string | null
          dynamic_data?: Json | null
          history?: Json | null
          id?: string
          is_deleted?: boolean | null
          is_submitted?: boolean | null
          lab_id?: string | null
          lab_name?: string | null
          notes?: string | null
          patient_age?: number | null
          patient_id?: string | null
          patient_name?: string
          patient_sex?: string | null
          remarks?: Json | null
          request_items?: Json | null
          request_name?: string | null
          request_type?: string
          status?: string
          updated_at?: string
          user_id?: string
          work_order_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "case_requests_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "case_requests_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "case_requests_doctor_id_fkey"
            columns: ["doctor_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "case_requests_lab_id_fkey"
            columns: ["lab_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "case_requests_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      case_service_attachments: {
        Row: {
          case_request_id: string
          case_request_item_id: string | null
          created_at: string
          file_name: string | null
          file_type: string | null
          file_url: string | null
          id: string
          service_index: number
          storage_path: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          case_request_id: string
          case_request_item_id?: string | null
          created_at?: string
          file_name?: string | null
          file_type?: string | null
          file_url?: string | null
          id?: string
          service_index?: number
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          case_request_id?: string
          case_request_item_id?: string | null
          created_at?: string
          file_name?: string | null
          file_type?: string | null
          file_url?: string | null
          id?: string
          service_index?: number
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "case_service_attachments_case_request_id_fkey"
            columns: ["case_request_id"]
            isOneToOne: false
            referencedRelation: "case_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "case_service_attachments_case_request_item_id_fkey"
            columns: ["case_request_item_id"]
            isOneToOne: false
            referencedRelation: "case_request_items"
            referencedColumns: ["id"]
          },
        ]
      }
      ceph_analyses: {
        Row: {
          calibration: NonNullable<Json>
          created_at: string
          created_by: string | null
          id: string
          image_asset_id: string | null
          is_deleted: boolean
          landmarks: NonNullable<Json>
          measurements: NonNullable<Json>
          norm_pack: string
          patient_id: string
          plan_id: string | null
          published_at: string | null
          status: string
          title: string
          tracing: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          calibration?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          image_asset_id?: string | null
          is_deleted?: boolean
          landmarks?: NonNullable<Json>
          measurements?: NonNullable<Json>
          norm_pack?: string
          patient_id: string
          plan_id?: string | null
          published_at?: string | null
          status?: string
          title?: string
          tracing?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          calibration?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          image_asset_id?: string | null
          is_deleted?: boolean
          landmarks?: NonNullable<Json>
          measurements?: NonNullable<Json>
          norm_pack?: string
          patient_id?: string
          plan_id?: string | null
          published_at?: string | null
          status?: string
          title?: string
          tracing?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ceph_analyses_image_asset_id_fkey"
            columns: ["image_asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ceph_analyses_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ceph_analyses_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "treatment_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      ceph_vto_scenarios: {
        Row: {
          analysis_id: string
          created_at: string
          created_by: string | null
          id: string
          is_deleted: boolean
          name: string
          outputs: NonNullable<Json>
          params: NonNullable<Json>
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          analysis_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_deleted?: boolean
          name?: string
          outputs?: NonNullable<Json>
          params?: NonNullable<Json>
          sort_order?: number
          updated_at?: string
        }
        Update: {
          analysis_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_deleted?: boolean
          name?: string
          outputs?: NonNullable<Json>
          params?: NonNullable<Json>
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ceph_vto_scenarios_analysis_id_fkey"
            columns: ["analysis_id"]
            isOneToOne: false
            referencedRelation: "ceph_analyses"
            referencedColumns: ["id"]
          },
        ]
      }
      circle_members: {
        Row: {
          added_by: string | null
          circle_id: string
          created_at: string
          id: string
          member_id: string
          member_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          added_by?: string | null
          circle_id: string
          created_at?: string
          id?: string
          member_id: string
          member_type: string
          updated_at?: string
        }
        Update: {
          added_by?: string | null
          circle_id?: string
          created_at?: string
          id?: string
          member_id?: string
          member_type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "circle_members_circle_id_fkey"
            columns: ["circle_id"]
            isOneToOne: false
            referencedRelation: "circles"
            referencedColumns: ["id"]
          },
        ]
      }
      circle_resources: {
        Row: {
          added_by: string | null
          circle_id: string
          created_at: string
          id: string
          resource_id: string
          resource_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          added_by?: string | null
          circle_id: string
          created_at?: string
          id?: string
          resource_id: string
          resource_type: string
          updated_at?: string
        }
        Update: {
          added_by?: string | null
          circle_id?: string
          created_at?: string
          id?: string
          resource_id?: string
          resource_type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "circle_resources_circle_id_fkey"
            columns: ["circle_id"]
            isOneToOne: false
            referencedRelation: "circles"
            referencedColumns: ["id"]
          },
        ]
      }
      circles: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_deleted: boolean
          is_system: boolean
          kind: string
          name: string
          org_id: string
          source_entity_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_deleted?: boolean
          is_system?: boolean
          kind?: string
          name: string
          org_id: string
          source_entity_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_deleted?: boolean
          is_system?: boolean
          kind?: string
          name?: string
          org_id?: string
          source_entity_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "circles_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "circles_source_entity_id_fkey"
            columns: ["source_entity_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
        ]
      }
      clinical_codes: {
        Row: {
          category: string
          code: string
          description: string
          id: string
          is_common: boolean | null
          subcategory: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string
          code: string
          description: string
          id?: string
          is_common?: boolean | null
          subcategory?: string | null
        }
        Update: {
          category?: string
          code?: string
          description?: string
          id?: string
          is_common?: boolean | null
          subcategory?: string | null
        }
        Relationships: []
      }
      clinical_findings: {
        Row: {
          attachments: Json | null
          clinical_note_id: string | null
          created_at: string
          created_by: string | null
          finding_description: string | null
          icd10_codes: Json | null
          id: string
          is_deleted: boolean | null
          patient_id: string
          preset_tags: NonNullable<Json>
          provider_id: string
          scope_kind: string
          scope_tokens: NonNullable<Json>
          severity: string | null
          status: string | null
          tooth_numbers: string[] | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          attachments?: Json | null
          clinical_note_id?: string | null
          created_at?: string
          created_by?: string | null
          finding_description?: string | null
          icd10_codes?: Json | null
          id?: string
          is_deleted?: boolean | null
          patient_id: string
          preset_tags?: NonNullable<Json>
          provider_id: string
          scope_kind?: string
          scope_tokens?: NonNullable<Json>
          severity?: string | null
          status?: string | null
          tooth_numbers?: string[] | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          attachments?: Json | null
          clinical_note_id?: string | null
          created_at?: string
          created_by?: string | null
          finding_description?: string | null
          icd10_codes?: Json | null
          id?: string
          is_deleted?: boolean | null
          patient_id?: string
          preset_tags?: NonNullable<Json>
          provider_id?: string
          scope_kind?: string
          scope_tokens?: NonNullable<Json>
          severity?: string | null
          status?: string | null
          tooth_numbers?: string[] | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clinical_findings_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      clinical_notes: {
        Row: {
          ai_generated: boolean | null
          appointment_id: string | null
          assessment: string | null
          created_at: string | null
          icd10_codes: Json | null
          id: string
          is_deleted: boolean | null
          note_type: string | null
          objective: string | null
          patient_id: string
          plan_text: string | null
          preset_tags: NonNullable<Json>
          provider_id: string
          subjective: string | null
          updated_at: string | null
          vitals: Json | null
          voice_recording_url: string | null
        }
        ComputedFields: never
        Insert: {
          ai_generated?: boolean | null
          appointment_id?: string | null
          assessment?: string | null
          created_at?: string | null
          icd10_codes?: Json | null
          id?: string
          is_deleted?: boolean | null
          note_type?: string | null
          objective?: string | null
          patient_id: string
          plan_text?: string | null
          preset_tags?: NonNullable<Json>
          provider_id: string
          subjective?: string | null
          updated_at?: string | null
          vitals?: Json | null
          voice_recording_url?: string | null
        }
        Update: {
          ai_generated?: boolean | null
          appointment_id?: string | null
          assessment?: string | null
          created_at?: string | null
          icd10_codes?: Json | null
          id?: string
          is_deleted?: boolean | null
          note_type?: string | null
          objective?: string | null
          patient_id?: string
          plan_text?: string | null
          preset_tags?: NonNullable<Json>
          provider_id?: string
          subjective?: string | null
          updated_at?: string | null
          vitals?: Json | null
          voice_recording_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clinical_notes_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      communication_inbox_state: {
        Row: {
          archived_at: string | null
          communication_id: string
          org_id: string
          tag: string
          updated_at: string
          updated_by: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          communication_id: string
          org_id: string
          tag?: string
          updated_at?: string
          updated_by: string
        }
        Update: {
          archived_at?: string | null
          communication_id?: string
          org_id?: string
          tag?: string
          updated_at?: string
          updated_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "communication_inbox_state_communication_id_fkey"
            columns: ["communication_id"]
            isOneToOne: false
            referencedRelation: "communications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "communication_inbox_state_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      communications: {
        Row: {
          attachments: Json | null
          case_id: string | null
          content: string | null
          created_at: string
          external_sender_email: string | null
          id: string
          is_deleted: boolean | null
          message: string | null
          recipient_ids: Json | null
          related_id: string | null
          related_type: string | null
          sender_id: string
          sender_name: string | null
          subject: string | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          attachments?: Json | null
          case_id?: string | null
          content?: string | null
          created_at?: string
          external_sender_email?: string | null
          id?: string
          is_deleted?: boolean | null
          message?: string | null
          recipient_ids?: Json | null
          related_id?: string | null
          related_type?: string | null
          sender_id: string
          sender_name?: string | null
          subject?: string | null
          type?: string | null
        }
        Update: {
          attachments?: Json | null
          case_id?: string | null
          content?: string | null
          created_at?: string
          external_sender_email?: string | null
          id?: string
          is_deleted?: boolean | null
          message?: string | null
          recipient_ids?: Json | null
          related_id?: string | null
          related_type?: string | null
          sender_id?: string
          sender_name?: string | null
          subject?: string | null
          type?: string | null
        }
        Relationships: []
      }
      consent_otps: {
        Row: {
          channel: string
          code_hash: string
          content_hash: string | null
          created_at: string
          created_by: string | null
          destination: string
          expires_at: string
          id: string
          patient_id: string
          signer_name: string | null
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          channel: string
          code_hash: string
          content_hash?: string | null
          created_at?: string
          created_by?: string | null
          destination: string
          expires_at?: string
          id?: string
          patient_id: string
          signer_name?: string | null
          used_at?: string | null
        }
        Update: {
          channel?: string
          code_hash?: string
          content_hash?: string | null
          created_at?: string
          created_by?: string | null
          destination?: string
          expires_at?: string
          id?: string
          patient_id?: string
          signer_name?: string | null
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "consent_otps_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      consent_templates: {
        Row: {
          body_html: string
          category: string | null
          created_at: string | null
          fields: Json | null
          id: string
          is_active: boolean | null
          name: string
        }
        ComputedFields: never
        Insert: {
          body_html: string
          category?: string | null
          created_at?: string | null
          fields?: Json | null
          id?: string
          is_active?: boolean | null
          name: string
        }
        Update: {
          body_html?: string
          category?: string | null
          created_at?: string | null
          fields?: Json | null
          id?: string
          is_active?: boolean | null
          name?: string
        }
        Relationships: []
      }
      contribution_claims: {
        Row: {
          basis: string
          billed_base: number
          claim_type: string
          cost_amount: number | null
          cost_treatment: string
          created_at: string
          created_by: string | null
          currency: string
          id: string
          invoice_id: string | null
          notes: string | null
          org_id: string | null
          party_entity_id: string | null
          party_kind_snapshot: string | null
          party_name_snapshot: string
          patient_id: string | null
          production_job_id: string | null
          rate_amount: number | null
          rate_effective_on: string
          rate_frozen_at: string
          rate_percent: number | null
          rate_source_line_id: string | null
          rate_source_schedule_id: string | null
          source_id: string | null
          source_type: string
          state: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          basis: string
          billed_base?: number
          claim_type: string
          cost_amount?: number | null
          cost_treatment?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          id?: string
          invoice_id?: string | null
          notes?: string | null
          org_id?: string | null
          party_entity_id?: string | null
          party_kind_snapshot?: string | null
          party_name_snapshot: string
          patient_id?: string | null
          production_job_id?: string | null
          rate_amount?: number | null
          rate_effective_on: string
          rate_frozen_at?: string
          rate_percent?: number | null
          rate_source_line_id?: string | null
          rate_source_schedule_id?: string | null
          source_id?: string | null
          source_type: string
          state?: string
          updated_at?: string
        }
        Update: {
          basis?: string
          billed_base?: number
          claim_type?: string
          cost_amount?: number | null
          cost_treatment?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          id?: string
          invoice_id?: string | null
          notes?: string | null
          org_id?: string | null
          party_entity_id?: string | null
          party_kind_snapshot?: string | null
          party_name_snapshot?: string
          patient_id?: string | null
          production_job_id?: string | null
          rate_amount?: number | null
          rate_effective_on?: string
          rate_frozen_at?: string
          rate_percent?: number | null
          rate_source_line_id?: string | null
          rate_source_schedule_id?: string | null
          source_id?: string | null
          source_type?: string
          state?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contribution_claims_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contribution_claims_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contribution_claims_party_entity_id_fkey"
            columns: ["party_entity_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contribution_claims_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contribution_claims_production_job_id_fkey"
            columns: ["production_job_id"]
            isOneToOne: false
            referencedRelation: "production_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contribution_claims_rate_source_line_id_fkey"
            columns: ["rate_source_line_id"]
            isOneToOne: false
            referencedRelation: "fee_schedule_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contribution_claims_rate_source_schedule_id_fkey"
            columns: ["rate_source_schedule_id"]
            isOneToOne: false
            referencedRelation: "fee_schedules"
            referencedColumns: ["id"]
          },
        ]
      }
      contribution_postings: {
        Row: {
          amount: number
          claim_id: string
          cleared_cash_at_posting: number
          cleared_cash_delta: number
          created_by: string | null
          currency: string
          id: string
          is_shadow: boolean
          notes: string | null
          period_end: string | null
          period_start: string | null
          posted_at: string
          posting_type: string
          receipt_id: string | null
          reverses_posting_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          claim_id: string
          cleared_cash_at_posting?: number
          cleared_cash_delta?: number
          created_by?: string | null
          currency?: string
          id?: string
          is_shadow?: boolean
          notes?: string | null
          period_end?: string | null
          period_start?: string | null
          posted_at?: string
          posting_type: string
          receipt_id?: string | null
          reverses_posting_id?: string | null
        }
        Update: {
          amount?: number
          claim_id?: string
          cleared_cash_at_posting?: number
          cleared_cash_delta?: number
          created_by?: string | null
          currency?: string
          id?: string
          is_shadow?: boolean
          notes?: string | null
          period_end?: string | null
          period_start?: string | null
          posted_at?: string
          posting_type?: string
          receipt_id?: string | null
          reverses_posting_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contribution_postings_claim_id_fkey"
            columns: ["claim_id"]
            isOneToOne: false
            referencedRelation: "contribution_claims"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contribution_postings_receipt_id_fkey"
            columns: ["receipt_id"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contribution_postings_reverses_posting_id_fkey"
            columns: ["reverses_posting_id"]
            isOneToOne: false
            referencedRelation: "contribution_postings"
            referencedColumns: ["id"]
          },
        ]
      }
      credit_applications: {
        Row: {
          amount: number
          applied_at: string
          applied_by: string | null
          id: string
          invoice_id: string | null
          is_shadow: boolean
          lot_id: string
          notes: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          applied_at?: string
          applied_by?: string | null
          id?: string
          invoice_id?: string | null
          is_shadow?: boolean
          lot_id: string
          notes?: string | null
        }
        Update: {
          amount?: number
          applied_at?: string
          applied_by?: string | null
          id?: string
          invoice_id?: string | null
          is_shadow?: boolean
          lot_id?: string
          notes?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "credit_applications_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credit_applications_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "credit_lots"
            referencedColumns: ["id"]
          },
        ]
      }
      credit_lots: {
        Row: {
          created_at: string
          created_by: string | null
          created_via: string
          currency: string
          expires_at: string | null
          id: string
          is_void: boolean
          issued_at: string
          notes: string | null
          org_id: string | null
          original_amount: number
          party_entity_id: string | null
          patient_id: string | null
          refundable_to_cash: boolean
          remaining_amount: number
          source: string
          source_invoice_id: string | null
          source_receipt_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          created_via?: string
          currency?: string
          expires_at?: string | null
          id?: string
          is_void?: boolean
          issued_at?: string
          notes?: string | null
          org_id?: string | null
          original_amount: number
          party_entity_id?: string | null
          patient_id?: string | null
          refundable_to_cash?: boolean
          remaining_amount: number
          source: string
          source_invoice_id?: string | null
          source_receipt_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          created_via?: string
          currency?: string
          expires_at?: string | null
          id?: string
          is_void?: boolean
          issued_at?: string
          notes?: string | null
          org_id?: string | null
          original_amount?: number
          party_entity_id?: string | null
          patient_id?: string | null
          refundable_to_cash?: boolean
          remaining_amount?: number
          source?: string
          source_invoice_id?: string | null
          source_receipt_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "credit_lots_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credit_lots_party_entity_id_fkey"
            columns: ["party_entity_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credit_lots_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credit_lots_source_invoice_id_fkey"
            columns: ["source_invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credit_lots_source_receipt_id_fkey"
            columns: ["source_receipt_id"]
            isOneToOne: false
            referencedRelation: "receipts"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_roles: {
        Row: {
          base_role: string
          created_at: string
          created_by: string | null
          id: string
          key: string
          label: string
        }
        ComputedFields: never
        Insert: {
          base_role: string
          created_at?: string
          created_by?: string | null
          id?: string
          key: string
          label: string
        }
        Update: {
          base_role?: string
          created_at?: string
          created_by?: string | null
          id?: string
          key?: string
          label?: string
        }
        Relationships: []
      }
      delegation_history: {
        Row: {
          changed_by: string | null
          created_at: string
          delegation_id: string
          from_assignee: string | null
          from_status: string | null
          id: string
          note: string | null
          to_assignee: string | null
          to_status: string | null
        }
        ComputedFields: never
        Insert: {
          changed_by?: string | null
          created_at?: string
          delegation_id: string
          from_assignee?: string | null
          from_status?: string | null
          id?: string
          note?: string | null
          to_assignee?: string | null
          to_status?: string | null
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          delegation_id?: string
          from_assignee?: string | null
          from_status?: string | null
          id?: string
          note?: string | null
          to_assignee?: string | null
          to_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "delegation_history_delegation_id_fkey"
            columns: ["delegation_id"]
            isOneToOne: false
            referencedRelation: "delegations"
            referencedColumns: ["id"]
          },
        ]
      }
      delegations: {
        Row: {
          assigned_by: string
          assigned_to: string
          created_at: string
          decided_at: string | null
          decision_note: string | null
          due_at: string | null
          entity_id: string
          entity_type: string
          id: string
          note: string | null
          patient_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_by: string
          assigned_to: string
          created_at?: string
          decided_at?: string | null
          decision_note?: string | null
          due_at?: string | null
          entity_id: string
          entity_type: string
          id?: string
          note?: string | null
          patient_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          assigned_by?: string
          assigned_to?: string
          created_at?: string
          decided_at?: string | null
          decision_note?: string | null
          due_at?: string | null
          entity_id?: string
          entity_type?: string
          id?: string
          note?: string | null
          patient_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      dental_history: {
        Row: {
          brushing_frequency: string | null
          chief_complaint: string | null
          created_at: string | null
          habits: string[] | null
          id: string
          last_dental_visit: string | null
          notes: string | null
          occlusion_class: string | null
          oral_hygiene: string | null
          patient_id: string
          periodontal_status: string | null
          previous_treatments: Json | null
          radiograph_findings: string | null
          tmj_assessment: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          brushing_frequency?: string | null
          chief_complaint?: string | null
          created_at?: string | null
          habits?: string[] | null
          id?: string
          last_dental_visit?: string | null
          notes?: string | null
          occlusion_class?: string | null
          oral_hygiene?: string | null
          patient_id: string
          periodontal_status?: string | null
          previous_treatments?: Json | null
          radiograph_findings?: string | null
          tmj_assessment?: string | null
          updated_at?: string | null
        }
        Update: {
          brushing_frequency?: string | null
          chief_complaint?: string | null
          created_at?: string | null
          habits?: string[] | null
          id?: string
          last_dental_visit?: string | null
          notes?: string | null
          occlusion_class?: string | null
          oral_hygiene?: string | null
          patient_id?: string
          periodontal_status?: string | null
          previous_treatments?: Json | null
          radiograph_findings?: string | null
          tmj_assessment?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "dental_history_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: true
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      device_lots: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          approval_requested_at: string | null
          approval_requested_by: string | null
          approval_required: boolean
          approved_at: string | null
          approved_by: string | null
          arch: string | null
          case_request_id: string | null
          created_at: string
          created_by: string | null
          delivered_at: string | null
          device_subtype: string | null
          device_type: string
          eta_delivery_date: string | null
          eta_ship_date: string | null
          handed_over_at: string | null
          handed_over_by: string | null
          id: string
          notes: string | null
          patient_id: string
          production_job_id: string | null
          quantity: number
          shipment_id: string | null
          shipped_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          approval_requested_at?: string | null
          approval_requested_by?: string | null
          approval_required?: boolean
          approved_at?: string | null
          approved_by?: string | null
          arch?: string | null
          case_request_id?: string | null
          created_at?: string
          created_by?: string | null
          delivered_at?: string | null
          device_subtype?: string | null
          device_type: string
          eta_delivery_date?: string | null
          eta_ship_date?: string | null
          handed_over_at?: string | null
          handed_over_by?: string | null
          id?: string
          notes?: string | null
          patient_id: string
          production_job_id?: string | null
          quantity?: number
          shipment_id?: string | null
          shipped_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          approval_requested_at?: string | null
          approval_requested_by?: string | null
          approval_required?: boolean
          approved_at?: string | null
          approved_by?: string | null
          arch?: string | null
          case_request_id?: string | null
          created_at?: string
          created_by?: string | null
          delivered_at?: string | null
          device_subtype?: string | null
          device_type?: string
          eta_delivery_date?: string | null
          eta_ship_date?: string | null
          handed_over_at?: string | null
          handed_over_by?: string | null
          id?: string
          notes?: string | null
          patient_id?: string
          production_job_id?: string | null
          quantity?: number
          shipment_id?: string | null
          shipped_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "device_lots_case_request_id_fkey"
            columns: ["case_request_id"]
            isOneToOne: false
            referencedRelation: "case_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "device_lots_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "device_lots_production_job_id_fkey"
            columns: ["production_job_id"]
            isOneToOne: false
            referencedRelation: "production_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "device_lots_shipment_id_fkey"
            columns: ["shipment_id"]
            isOneToOne: false
            referencedRelation: "shipments"
            referencedColumns: ["id"]
          },
        ]
      }
      document_counters: {
        Row: {
          last_value: number
          prefix: string
          updated_at: string
          year: number
        }
        ComputedFields: never
        Insert: {
          last_value?: number
          prefix: string
          updated_at?: string
          year: number
        }
        Update: {
          last_value?: number
          prefix?: string
          updated_at?: string
          year?: number
        }
        Relationships: []
      }
      domain_events: {
        Row: {
          actor_id: string | null
          actor_type: string
          aggregate_id: string
          aggregate_type: string
          attempts: number
          caused_by_event_id: string | null
          depth: number
          event_type: string
          id: string
          last_error: string | null
          next_attempt_at: string | null
          occurred_at: string
          patient_id: string | null
          payload: NonNullable<Json>
          processed_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          actor_type?: string
          aggregate_id: string
          aggregate_type: string
          attempts?: number
          caused_by_event_id?: string | null
          depth?: number
          event_type: string
          id?: string
          last_error?: string | null
          next_attempt_at?: string | null
          occurred_at?: string
          patient_id?: string | null
          payload?: NonNullable<Json>
          processed_at?: string | null
          status?: string
        }
        Update: {
          actor_id?: string | null
          actor_type?: string
          aggregate_id?: string
          aggregate_type?: string
          attempts?: number
          caused_by_event_id?: string | null
          depth?: number
          event_type?: string
          id?: string
          last_error?: string | null
          next_attempt_at?: string | null
          occurred_at?: string
          patient_id?: string | null
          payload?: NonNullable<Json>
          processed_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "domain_events_caused_by_event_id_fkey"
            columns: ["caused_by_event_id"]
            isOneToOne: false
            referencedRelation: "domain_events"
            referencedColumns: ["id"]
          },
        ]
      }
      edge_rate_limit_hits: {
        Row: {
          bucket: string
          hit_at: string
          id: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          bucket: string
          hit_at?: string
          id?: number
          user_id?: string | null
        }
        Update: {
          bucket?: string
          hit_at?: string
          id?: number
          user_id?: string | null
        }
        Relationships: []
      }
      edit_history: {
        Row: {
          edited_at: string
          edited_by: string
          entity_id: string
          entity_type: string
          field_name: string
          id: string
          new_value: string | null
          old_value: string | null
        }
        ComputedFields: never
        Insert: {
          edited_at?: string
          edited_by: string
          entity_id: string
          entity_type: string
          field_name: string
          id?: string
          new_value?: string | null
          old_value?: string | null
        }
        Update: {
          edited_at?: string
          edited_by?: string
          entity_id?: string
          entity_type?: string
          field_name?: string
          id?: string
          new_value?: string | null
          old_value?: string | null
        }
        Relationships: []
      }
      email_send_log: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          message_id: string | null
          metadata: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email?: string
          status?: string
          template_name?: string
        }
        Relationships: []
      }
      email_send_state: {
        Row: {
          auth_email_ttl_minutes: number
          batch_size: number
          id: number
          retry_after_until: string | null
          send_delay_ms: number
          transactional_email_ttl_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Update: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_templates: {
        Row: {
          body_template: string
          created_at: string
          event_type: string
          id: string
          is_active: boolean | null
          name: string | null
          subject_template: string
          trigger_event: string | null
        }
        ComputedFields: never
        Insert: {
          body_template: string
          created_at?: string
          event_type: string
          id?: string
          is_active?: boolean | null
          name?: string | null
          subject_template: string
          trigger_event?: string | null
        }
        Update: {
          body_template?: string
          created_at?: string
          event_type?: string
          id?: string
          is_active?: boolean | null
          name?: string | null
          subject_template?: string
          trigger_event?: string | null
        }
        Relationships: []
      }
      email_unsubscribe_tokens: {
        Row: {
          created_at: string
          email: string
          id: string
          token: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: []
      }
      entity_affiliations: {
        Row: {
          clinic_id: string
          created_at: string
          doctor_id: string
          ended_on: string | null
          id: string
          is_primary: boolean
          notes: string | null
          started_on: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          clinic_id: string
          created_at?: string
          doctor_id: string
          ended_on?: string | null
          id?: string
          is_primary?: boolean
          notes?: string | null
          started_on?: string | null
          updated_at?: string
        }
        Update: {
          clinic_id?: string
          created_at?: string
          doctor_id?: string
          ended_on?: string | null
          id?: string
          is_primary?: boolean
          notes?: string | null
          started_on?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "entity_affiliations_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entity_affiliations_doctor_id_fkey"
            columns: ["doctor_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
        ]
      }
      entity_circle_optout: {
        Row: {
          created_at: string
          created_by: string | null
          entity_id: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          entity_id: string
          reason?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          entity_id?: string
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "entity_circle_optout_entity_id_fkey"
            columns: ["entity_id"]
            isOneToOne: true
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
        ]
      }
      entity_links: {
        Row: {
          created_at: string
          created_by: string | null
          from_id: string
          from_kind: string
          id: string
          metadata: NonNullable<Json>
          rel_type: string
          to_id: string
          to_kind: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          from_id: string
          from_kind: string
          id?: string
          metadata?: NonNullable<Json>
          rel_type: string
          to_id: string
          to_kind: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          from_id?: string
          from_kind?: string
          id?: string
          metadata?: NonNullable<Json>
          rel_type?: string
          to_id?: string
          to_kind?: string
        }
        Relationships: []
      }
      entity_preset_tags: {
        Row: {
          created_at: string
          created_by: string | null
          entity_id: string
          entity_type: string
          id: string
          patient_id: string | null
          preset_code: string | null
          preset_id: string | null
          preset_label: string | null
          scope: string | null
          section: string | null
          version: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          entity_id: string
          entity_type: string
          id?: string
          patient_id?: string | null
          preset_code?: string | null
          preset_id?: string | null
          preset_label?: string | null
          scope?: string | null
          section?: string | null
          version?: number | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          entity_id?: string
          entity_type?: string
          id?: string
          patient_id?: string | null
          preset_code?: string | null
          preset_id?: string | null
          preset_label?: string | null
          scope?: string | null
          section?: string | null
          version?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "entity_preset_tags_preset_id_fkey"
            columns: ["preset_id"]
            isOneToOne: false
            referencedRelation: "presets"
            referencedColumns: ["id"]
          },
        ]
      }
      entity_users: {
        Row: {
          created_at: string
          entity_id: string | null
          id: string
          is_primary: boolean
          org_id: string | null
          removed_at: string | null
          removed_by: string | null
          role: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entity_id?: string | null
          id?: string
          is_primary?: boolean
          org_id?: string | null
          removed_at?: string | null
          removed_by?: string | null
          role?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          entity_id?: string | null
          id?: string
          is_primary?: boolean
          org_id?: string | null
          removed_at?: string | null
          removed_by?: string | null
          role?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "entity_users_entity_id_fkey"
            columns: ["entity_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entity_users_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      event_reaction_runs: {
        Row: {
          attempts: number
          created_at: string
          error: string | null
          event_id: string
          finished_at: string | null
          id: string
          reaction_name: string
          result: Json | null
          started_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          error?: string | null
          event_id: string
          finished_at?: string | null
          id?: string
          reaction_name: string
          result?: Json | null
          started_at?: string | null
          status?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          error?: string | null
          event_id?: string
          finished_at?: string | null
          id?: string
          reaction_name?: string
          result?: Json | null
          started_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_reaction_runs_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "domain_events"
            referencedColumns: ["id"]
          },
        ]
      }
      event_reactions: {
        Row: {
          condition: NonNullable<Json>
          config: NonNullable<Json>
          created_at: string
          description: string | null
          event_type: string
          handler: string
          id: string
          is_active: boolean
          is_critical: boolean
          name: string
          run_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          condition?: NonNullable<Json>
          config?: NonNullable<Json>
          created_at?: string
          description?: string | null
          event_type: string
          handler: string
          id?: string
          is_active?: boolean
          is_critical?: boolean
          name: string
          run_order?: number
          updated_at?: string
        }
        Update: {
          condition?: NonNullable<Json>
          config?: NonNullable<Json>
          created_at?: string
          description?: string | null
          event_type?: string
          handler?: string
          id?: string
          is_active?: boolean
          is_critical?: boolean
          name?: string
          run_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      expenses: {
        Row: {
          amount: number
          amount_base: number | null
          assigned_user_id: string | null
          base_currency: string
          category: string | null
          created_at: string
          currency: string | null
          description: string | null
          fx_captured_at: string | null
          fx_rate: number | null
          fx_source: string | null
          id: string
          invoice_id: string | null
          is_billable: boolean | null
          is_deleted: boolean | null
          items: NonNullable<Json>
          notes: string | null
          patient_id: string | null
          production_job_id: string | null
          user_id: string | null
          vendor_name: string | null
          visible_to_client: boolean | null
        }
        ComputedFields: never
        Insert: {
          amount?: number
          amount_base?: number | null
          assigned_user_id?: string | null
          base_currency?: string
          category?: string | null
          created_at?: string
          currency?: string | null
          description?: string | null
          fx_captured_at?: string | null
          fx_rate?: number | null
          fx_source?: string | null
          id?: string
          invoice_id?: string | null
          is_billable?: boolean | null
          is_deleted?: boolean | null
          items?: NonNullable<Json>
          notes?: string | null
          patient_id?: string | null
          production_job_id?: string | null
          user_id?: string | null
          vendor_name?: string | null
          visible_to_client?: boolean | null
        }
        Update: {
          amount?: number
          amount_base?: number | null
          assigned_user_id?: string | null
          base_currency?: string
          category?: string | null
          created_at?: string
          currency?: string | null
          description?: string | null
          fx_captured_at?: string | null
          fx_rate?: number | null
          fx_source?: string | null
          id?: string
          invoice_id?: string | null
          is_billable?: boolean | null
          is_deleted?: boolean | null
          items?: NonNullable<Json>
          notes?: string | null
          patient_id?: string | null
          production_job_id?: string | null
          user_id?: string | null
          vendor_name?: string | null
          visible_to_client?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "expenses_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_schedule_lines: {
        Row: {
          amount: number | null
          basis: string
          created_at: string
          id: string
          notes: string | null
          percent: number | null
          schedule_id: string
          service_code: string | null
          service_label: string | null
          service_preset_id: string | null
          tier_max: number | null
          tier_min: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          basis: string
          created_at?: string
          id?: string
          notes?: string | null
          percent?: number | null
          schedule_id: string
          service_code?: string | null
          service_label?: string | null
          service_preset_id?: string | null
          tier_max?: number | null
          tier_min?: number | null
          updated_at?: string
        }
        Update: {
          amount?: number | null
          basis?: string
          created_at?: string
          id?: string
          notes?: string | null
          percent?: number | null
          schedule_id?: string
          service_code?: string | null
          service_label?: string | null
          service_preset_id?: string | null
          tier_max?: number | null
          tier_min?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fee_schedule_lines_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "fee_schedules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_schedule_lines_service_preset_id_fkey"
            columns: ["service_preset_id"]
            isOneToOne: false
            referencedRelation: "presets"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_schedules: {
        Row: {
          claim_type: string | null
          created_at: string
          created_by: string | null
          currency: string
          effective_from: string
          effective_to: string | null
          id: string
          is_active: boolean
          layer: string
          name: string
          notes: string | null
          org_id: string | null
          party_entity_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          claim_type?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          effective_from?: string
          effective_to?: string | null
          id?: string
          is_active?: boolean
          layer: string
          name: string
          notes?: string | null
          org_id?: string | null
          party_entity_id?: string | null
          updated_at?: string
        }
        Update: {
          claim_type?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          effective_from?: string
          effective_to?: string | null
          id?: string
          is_active?: boolean
          layer?: string
          name?: string
          notes?: string | null
          org_id?: string | null
          party_entity_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fee_schedules_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fee_schedules_party_entity_id_fkey"
            columns: ["party_entity_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
        ]
      }
      identity_backfill_log: {
        Row: {
          column_name: string
          created_at: string
          id: string
          matched_on: string | null
          new_value: string | null
          old_value: string | null
          run_id: string
          source_id: string
          source_table: string
        }
        ComputedFields: never
        Insert: {
          column_name: string
          created_at?: string
          id?: string
          matched_on?: string | null
          new_value?: string | null
          old_value?: string | null
          run_id: string
          source_id: string
          source_table: string
        }
        Update: {
          column_name?: string
          created_at?: string
          id?: string
          matched_on?: string | null
          new_value?: string | null
          old_value?: string | null
          run_id?: string
          source_id?: string
          source_table?: string
        }
        Relationships: []
      }
      identity_review_queue: {
        Row: {
          candidate_entity_id: string | null
          created_at: string
          field: string
          id: string
          kind: string
          notes: string | null
          raw_value: string | null
          reason: string
          resolved_at: string | null
          resolved_by: string | null
          resolved_entity_id: string | null
          source_id: string
          source_label: string | null
          source_table: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          candidate_entity_id?: string | null
          created_at?: string
          field: string
          id?: string
          kind: string
          notes?: string | null
          raw_value?: string | null
          reason: string
          resolved_at?: string | null
          resolved_by?: string | null
          resolved_entity_id?: string | null
          source_id: string
          source_label?: string | null
          source_table: string
          status?: string
          updated_at?: string
        }
        Update: {
          candidate_entity_id?: string | null
          created_at?: string
          field?: string
          id?: string
          kind?: string
          notes?: string | null
          raw_value?: string | null
          reason?: string
          resolved_at?: string | null
          resolved_by?: string | null
          resolved_entity_id?: string | null
          source_id?: string
          source_label?: string | null
          source_table?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "identity_review_queue_candidate_entity_id_fkey"
            columns: ["candidate_entity_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "identity_review_queue_resolved_entity_id_fkey"
            columns: ["resolved_entity_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
        ]
      }
      impersonation_sessions: {
        Row: {
          admin_user_id: string
          created_at: string
          ended_at: string | null
          ended_reason: string | null
          id: string
          started_at: string
          target_role: string | null
          target_user_id: string
          updated_at: string
          writes_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          admin_user_id: string
          created_at?: string
          ended_at?: string | null
          ended_reason?: string | null
          id?: string
          started_at?: string
          target_role?: string | null
          target_user_id: string
          updated_at?: string
          writes_enabled?: boolean
        }
        Update: {
          admin_user_id?: string
          created_at?: string
          ended_at?: string | null
          ended_reason?: string | null
          id?: string
          started_at?: string
          target_role?: string | null
          target_user_id?: string
          updated_at?: string
          writes_enabled?: boolean
        }
        Relationships: []
      }
      inbound_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          phone: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          sender_email: string
          sender_name: string
          status: string
          subject: string
          verified_at: string | null
          verify_expires_at: string | null
          verify_token_hash: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          phone?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          sender_email: string
          sender_name: string
          status?: string
          subject: string
          verified_at?: string | null
          verify_expires_at?: string | null
          verify_token_hash?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          phone?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          sender_email?: string
          sender_name?: string
          status?: string
          subject?: string
          verified_at?: string | null
          verify_expires_at?: string | null
          verify_token_hash?: string | null
        }
        Relationships: []
      }
      inbound_senders: {
        Row: {
          email: string
          trust: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          email: string
          trust: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          email?: string
          trust?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      inventory_items: {
        Row: {
          category: string | null
          cost_per_unit: number | null
          created_at: string | null
          current_stock: number | null
          id: string
          is_deleted: boolean | null
          master_item_id: string | null
          min_stock: number | null
          name: string
          notes: string | null
          org_id: string | null
          supplier: string | null
          unit: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          cost_per_unit?: number | null
          created_at?: string | null
          current_stock?: number | null
          id?: string
          is_deleted?: boolean | null
          master_item_id?: string | null
          min_stock?: number | null
          name: string
          notes?: string | null
          org_id?: string | null
          supplier?: string | null
          unit?: string | null
          updated_at?: string | null
        }
        Update: {
          category?: string | null
          cost_per_unit?: number | null
          created_at?: string | null
          current_stock?: number | null
          id?: string
          is_deleted?: boolean | null
          master_item_id?: string | null
          min_stock?: number | null
          name?: string
          notes?: string | null
          org_id?: string | null
          supplier?: string | null
          unit?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_items_master_item_id_fkey"
            columns: ["master_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_items_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_transactions: {
        Row: {
          created_at: string | null
          created_by: string | null
          id: string
          item_id: string
          job_id: string | null
          notes: string | null
          org_id: string | null
          procedure_record_id: string | null
          qty: number
          transaction_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          item_id: string
          job_id?: string | null
          notes?: string | null
          org_id?: string | null
          procedure_record_id?: string | null
          qty: number
          transaction_type?: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          item_id?: string
          job_id?: string | null
          notes?: string | null
          org_id?: string | null
          procedure_record_id?: string | null
          qty?: number
          transaction_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_transactions_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transactions_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "production_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transactions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_lock_backfill: {
        Row: {
          amount_usd: number | null
          balance_due: number | null
          batch: string
          created_at: string
          id: string
          invoice_id: string
          invoice_number: string | null
          locked_at: string
          previous_is_locked: boolean
          receipt_count: number | null
          receipts_sum: number | null
          reverted_at: string | null
          reverted_by: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_usd?: number | null
          balance_due?: number | null
          batch: string
          created_at?: string
          id?: string
          invoice_id: string
          invoice_number?: string | null
          locked_at?: string
          previous_is_locked: boolean
          receipt_count?: number | null
          receipts_sum?: number | null
          reverted_at?: string | null
          reverted_by?: string | null
          updated_at?: string
        }
        Update: {
          amount_usd?: number | null
          balance_due?: number | null
          batch?: string
          created_at?: string
          id?: string
          invoice_id?: string
          invoice_number?: string | null
          locked_at?: string
          previous_is_locked?: boolean
          receipt_count?: number | null
          receipts_sum?: number | null
          reverted_at?: string | null
          reverted_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_lock_backfill_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          amount_base: number
          amount_usd: number
          appointment_id: string | null
          awaiting_reception: boolean
          balance_due: number | null
          case_request_id: string | null
          case_request_item_id: string | null
          client_details: Json | null
          client_entity_id: string | null
          client_selection_locked_at: string | null
          created_at: string
          currency_local: string | null
          deleted_at: string | null
          deleted_by: string | null
          discount_data: Json | null
          display_id: string | null
          due_date: string | null
          exchange_rate: number | null
          export_scheme: string | null
          fx_captured_at: string | null
          fx_source: string | null
          gst_number: string | null
          hsn_code: string | null
          id: string
          invoice_number: string | null
          is_deleted: boolean | null
          is_dynamic: boolean
          is_export: boolean
          is_locked: boolean | null
          issuer_org_id: string | null
          items: Json | null
          merchant_details: Json | null
          parent_invoice_id: string | null
          patient_id: string | null
          patient_name: string
          phase_id: string | null
          place_of_supply: string | null
          place_of_supply_country: string | null
          place_of_supply_state_code: string | null
          plan_id: string | null
          plan_option_id: string | null
          presets_applied: Json | null
          primary_user_id: string | null
          production_job_id: string | null
          receipt_url: string | null
          secondary_user_ids: Json | null
          share_expires_at: string | null
          share_pin: string | null
          share_token: string | null
          status: string
          tax_data: Json | null
          type: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_base?: number
          amount_usd?: number
          appointment_id?: string | null
          awaiting_reception?: boolean
          balance_due?: number | null
          case_request_id?: string | null
          case_request_item_id?: string | null
          client_details?: Json | null
          client_entity_id?: string | null
          client_selection_locked_at?: string | null
          created_at?: string
          currency_local?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          discount_data?: Json | null
          display_id?: string | null
          due_date?: string | null
          exchange_rate?: number | null
          export_scheme?: string | null
          fx_captured_at?: string | null
          fx_source?: string | null
          gst_number?: string | null
          hsn_code?: string | null
          id?: string
          invoice_number?: string | null
          is_deleted?: boolean | null
          is_dynamic?: boolean
          is_export?: boolean
          is_locked?: boolean | null
          issuer_org_id?: string | null
          items?: Json | null
          merchant_details?: Json | null
          parent_invoice_id?: string | null
          patient_id?: string | null
          patient_name: string
          phase_id?: string | null
          place_of_supply?: string | null
          place_of_supply_country?: string | null
          place_of_supply_state_code?: string | null
          plan_id?: string | null
          plan_option_id?: string | null
          presets_applied?: Json | null
          primary_user_id?: string | null
          production_job_id?: string | null
          receipt_url?: string | null
          secondary_user_ids?: Json | null
          share_expires_at?: string | null
          share_pin?: string | null
          share_token?: string | null
          status?: string
          tax_data?: Json | null
          type?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_base?: number
          amount_usd?: number
          appointment_id?: string | null
          awaiting_reception?: boolean
          balance_due?: number | null
          case_request_id?: string | null
          case_request_item_id?: string | null
          client_details?: Json | null
          client_entity_id?: string | null
          client_selection_locked_at?: string | null
          created_at?: string
          currency_local?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          discount_data?: Json | null
          display_id?: string | null
          due_date?: string | null
          exchange_rate?: number | null
          export_scheme?: string | null
          fx_captured_at?: string | null
          fx_source?: string | null
          gst_number?: string | null
          hsn_code?: string | null
          id?: string
          invoice_number?: string | null
          is_deleted?: boolean | null
          is_dynamic?: boolean
          is_export?: boolean
          is_locked?: boolean | null
          issuer_org_id?: string | null
          items?: Json | null
          merchant_details?: Json | null
          parent_invoice_id?: string | null
          patient_id?: string | null
          patient_name?: string
          phase_id?: string | null
          place_of_supply?: string | null
          place_of_supply_country?: string | null
          place_of_supply_state_code?: string | null
          plan_id?: string | null
          plan_option_id?: string | null
          presets_applied?: Json | null
          primary_user_id?: string | null
          production_job_id?: string | null
          receipt_url?: string | null
          secondary_user_ids?: Json | null
          share_expires_at?: string | null
          share_pin?: string | null
          share_token?: string | null
          status?: string
          tax_data?: Json | null
          type?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoices_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_case_request_id_fkey"
            columns: ["case_request_id"]
            isOneToOne: false
            referencedRelation: "case_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_client_entity_id_fkey"
            columns: ["client_entity_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_issuer_org_id_fkey"
            columns: ["issuer_org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_parent_invoice_id_fkey"
            columns: ["parent_invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_phase_id_fkey"
            columns: ["phase_id"]
            isOneToOne: false
            referencedRelation: "phases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "treatment_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_plan_option_id_fkey"
            columns: ["plan_option_id"]
            isOneToOne: false
            referencedRelation: "treatment_plan_options"
            referencedColumns: ["id"]
          },
        ]
      }
      journey_steps: {
        Row: {
          assigned_to: string | null
          completed_at: string | null
          created_at: string
          description: string | null
          due_at: string | null
          id: string
          journey_id: string
          metadata: NonNullable<Json>
          seq: number
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          completed_at?: string | null
          created_at?: string
          description?: string | null
          due_at?: string | null
          id?: string
          journey_id: string
          metadata?: NonNullable<Json>
          seq?: number
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          assigned_to?: string | null
          completed_at?: string | null
          created_at?: string
          description?: string | null
          due_at?: string | null
          id?: string
          journey_id?: string
          metadata?: NonNullable<Json>
          seq?: number
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "journey_steps_journey_id_fkey"
            columns: ["journey_id"]
            isOneToOne: false
            referencedRelation: "journeys"
            referencedColumns: ["id"]
          },
        ]
      }
      journeys: {
        Row: {
          completed_at: string | null
          created_at: string
          created_by: string | null
          current_stage: string | null
          deleted_at: string | null
          deleted_by: string | null
          goal: string | null
          id: string
          is_deleted: boolean
          kind: string
          metadata: NonNullable<Json>
          owner_user_id: string | null
          patient_id: string | null
          sla_due_at: string | null
          started_at: string
          status: string
          subject_id: string
          subject_kind: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          current_stage?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          goal?: string | null
          id?: string
          is_deleted?: boolean
          kind: string
          metadata?: NonNullable<Json>
          owner_user_id?: string | null
          patient_id?: string | null
          sla_due_at?: string | null
          started_at?: string
          status?: string
          subject_id: string
          subject_kind: string
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          current_stage?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          goal?: string | null
          id?: string
          is_deleted?: boolean
          kind?: string
          metadata?: NonNullable<Json>
          owner_user_id?: string | null
          patient_id?: string | null
          sla_due_at?: string | null
          started_at?: string
          status?: string
          subject_id?: string
          subject_kind?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "journeys_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      kb_chunks: {
        Row: {
          chunk_index: number
          content: string
          created_at: string
          doc_id: string
          embedding: Json | null
          id: string
          page: number | null
        }
        ComputedFields: never
        Insert: {
          chunk_index?: number
          content: string
          created_at?: string
          doc_id: string
          embedding?: Json | null
          id?: string
          page?: number | null
        }
        Update: {
          chunk_index?: number
          content?: string
          created_at?: string
          doc_id?: string
          embedding?: Json | null
          id?: string
          page?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "kb_chunks_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "kb_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      kb_documents: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          archived_at: string | null
          archived_by: string | null
          content_type: string
          created_at: string
          decision_reason: string | null
          effective_from: string | null
          file_url: string | null
          id: string
          mime_type: string | null
          module_tag: string
          org_id: string | null
          owner_user_id: string | null
          processed_at: string | null
          publication_state: string
          published_at: string | null
          published_by: string | null
          purposes: string[]
          region: string
          review_due: string | null
          reviewer_user_id: string | null
          scope: string
          source_type: string
          status: string
          storage_bucket: string | null
          storage_path: string | null
          submitted_at: string | null
          submitted_by: string | null
          summary: string | null
          superseded_by: string | null
          title: string | null
          updated_at: string
          uploaded_by: string | null
          uses: string[]
          version: string
          visible_roles: string[]
          kb_doc_is_live: boolean | null
        }
        ComputedFields: "kb_doc_is_live"
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          archived_at?: string | null
          archived_by?: string | null
          content_type?: string
          created_at?: string
          decision_reason?: string | null
          effective_from?: string | null
          file_url?: string | null
          id?: string
          mime_type?: string | null
          module_tag?: string
          org_id?: string | null
          owner_user_id?: string | null
          processed_at?: string | null
          publication_state?: string
          published_at?: string | null
          published_by?: string | null
          purposes?: string[]
          region?: string
          review_due?: string | null
          reviewer_user_id?: string | null
          scope?: string
          source_type?: string
          status?: string
          storage_bucket?: string | null
          storage_path?: string | null
          submitted_at?: string | null
          submitted_by?: string | null
          summary?: string | null
          superseded_by?: string | null
          title?: string | null
          updated_at?: string
          uploaded_by?: string | null
          uses?: string[]
          version?: string
          visible_roles?: string[]
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          archived_at?: string | null
          archived_by?: string | null
          content_type?: string
          created_at?: string
          decision_reason?: string | null
          effective_from?: string | null
          file_url?: string | null
          id?: string
          mime_type?: string | null
          module_tag?: string
          org_id?: string | null
          owner_user_id?: string | null
          processed_at?: string | null
          publication_state?: string
          published_at?: string | null
          published_by?: string | null
          purposes?: string[]
          region?: string
          review_due?: string | null
          reviewer_user_id?: string | null
          scope?: string
          source_type?: string
          status?: string
          storage_bucket?: string | null
          storage_path?: string | null
          submitted_at?: string | null
          submitted_by?: string | null
          summary?: string | null
          superseded_by?: string | null
          title?: string | null
          updated_at?: string
          uploaded_by?: string | null
          uses?: string[]
          version?: string
          visible_roles?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "kb_documents_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kb_documents_superseded_by_fkey"
            columns: ["superseded_by"]
            isOneToOne: false
            referencedRelation: "kb_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      kb_history: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          detail: NonNullable<Json>
          doc_id: string | null
          from_state: string | null
          guidance_id: string | null
          id: string
          to_state: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          doc_id?: string | null
          from_state?: string | null
          guidance_id?: string | null
          id?: string
          to_state?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          doc_id?: string | null
          from_state?: string | null
          guidance_id?: string | null
          id?: string
          to_state?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "kb_history_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "kb_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kb_history_guidance_id_fkey"
            columns: ["guidance_id"]
            isOneToOne: false
            referencedRelation: "kb_internal_guidance"
            referencedColumns: ["id"]
          },
        ]
      }
      kb_internal_guidance: {
        Row: {
          activated_at: string | null
          activated_by: string | null
          body: string
          created_at: string
          created_by: string | null
          environment: string
          guidance_kind: string
          id: string
          module_tag: string
          owner_user_id: string | null
          region: string
          retired_at: string | null
          retired_by: string | null
          reviewer_user_id: string | null
          status: string
          title: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          activated_at?: string | null
          activated_by?: string | null
          body: string
          created_at?: string
          created_by?: string | null
          environment?: string
          guidance_kind?: string
          id?: string
          module_tag?: string
          owner_user_id?: string | null
          region?: string
          retired_at?: string | null
          retired_by?: string | null
          reviewer_user_id?: string | null
          status?: string
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          activated_at?: string | null
          activated_by?: string | null
          body?: string
          created_at?: string
          created_by?: string | null
          environment?: string
          guidance_kind?: string
          id?: string
          module_tag?: string
          owner_user_id?: string | null
          region?: string
          retired_at?: string | null
          retired_by?: string | null
          reviewer_user_id?: string | null
          status?: string
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
      kb_lexicon: {
        Row: {
          active: boolean
          categories: string[]
          category: string
          created_at: string
          created_by: string | null
          id: string
          note: string | null
          scope: string
          spoken_variants: string[]
          term: string
          updated_at: string
          visible_roles: string[]
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          categories?: string[]
          category?: string
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          scope?: string
          spoken_variants?: string[]
          term: string
          updated_at?: string
          visible_roles?: string[]
        }
        Update: {
          active?: boolean
          categories?: string[]
          category?: string
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          scope?: string
          spoken_variants?: string[]
          term?: string
          updated_at?: string
          visible_roles?: string[]
        }
        Relationships: []
      }
      kb_tags: {
        Row: {
          confidence: number | null
          created_at: string
          doc_id: string
          id: string
          tag: string
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          created_at?: string
          doc_id: string
          id?: string
          tag: string
        }
        Update: {
          confidence?: number | null
          created_at?: string
          doc_id?: string
          id?: string
          tag?: string
        }
        Relationships: [
          {
            foreignKeyName: "kb_tags_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "kb_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      lock_backfill_proof: {
        Row: {
          id: string
          result: NonNullable<Json>
          taken_at: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          result: NonNullable<Json>
          taken_at?: string
        }
        Update: {
          id?: string
          result?: NonNullable<Json>
          taken_at?: string
        }
        Relationships: []
      }
      medical_history: {
        Row: {
          alcohol: string | null
          allergies: string[] | null
          blood_group: string | null
          bp_diastolic: number | null
          bp_systolic: number | null
          conditions: string[] | null
          created_at: string | null
          diabetes_status: string | null
          emergency_contact_name: string | null
          emergency_contact_phone: string | null
          id: string
          medications: string[] | null
          notes: string | null
          patient_id: string
          pregnancy_status: string | null
          previous_surgeries: string | null
          smoking: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          alcohol?: string | null
          allergies?: string[] | null
          blood_group?: string | null
          bp_diastolic?: number | null
          bp_systolic?: number | null
          conditions?: string[] | null
          created_at?: string | null
          diabetes_status?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          id?: string
          medications?: string[] | null
          notes?: string | null
          patient_id: string
          pregnancy_status?: string | null
          previous_surgeries?: string | null
          smoking?: string | null
          updated_at?: string | null
        }
        Update: {
          alcohol?: string | null
          allergies?: string[] | null
          blood_group?: string | null
          bp_diastolic?: number | null
          bp_systolic?: number | null
          conditions?: string[] | null
          created_at?: string | null
          diabetes_status?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          id?: string
          medications?: string[] | null
          notes?: string | null
          patient_id?: string
          pregnancy_status?: string | null
          previous_surgeries?: string | null
          smoking?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "medical_history_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: true
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      member_invites: {
        Row: {
          approved_by: string | null
          assignment_entity_id: string | null
          assignment_type: string | null
          assignment_value: string | null
          auth_user_id: string | null
          completed_at: string | null
          created_at: string
          display_name: string | null
          email: string
          global_role: string
          id: string
          intentional_no_access: boolean
          invited_by: string | null
          last_error: string | null
          no_access_reason: string | null
          org_id: string
          org_role: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved_by?: string | null
          assignment_entity_id?: string | null
          assignment_type?: string | null
          assignment_value?: string | null
          auth_user_id?: string | null
          completed_at?: string | null
          created_at?: string
          display_name?: string | null
          email: string
          global_role?: string
          id?: string
          intentional_no_access?: boolean
          invited_by?: string | null
          last_error?: string | null
          no_access_reason?: string | null
          org_id: string
          org_role?: string
          status?: string
          updated_at?: string
        }
        Update: {
          approved_by?: string | null
          assignment_entity_id?: string | null
          assignment_type?: string | null
          assignment_value?: string | null
          auth_user_id?: string | null
          completed_at?: string | null
          created_at?: string
          display_name?: string | null
          email?: string
          global_role?: string
          id?: string
          intentional_no_access?: boolean
          invited_by?: string | null
          last_error?: string | null
          no_access_reason?: string | null
          org_id?: string
          org_role?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_invites_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      message_reply_tokens: {
        Row: {
          case_id: string | null
          communication_id: string
          created_at: string
          entity_id: string | null
          expires_at: string
          id: string
          last_used_at: string | null
          recipient_email: string
          recipient_name: string | null
          revoked_at: string | null
          subject: string | null
          token_hash: string
          use_count: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          case_id?: string | null
          communication_id: string
          created_at?: string
          entity_id?: string | null
          expires_at: string
          id?: string
          last_used_at?: string | null
          recipient_email: string
          recipient_name?: string | null
          revoked_at?: string | null
          subject?: string | null
          token_hash: string
          use_count?: number
          user_id?: string | null
        }
        Update: {
          case_id?: string | null
          communication_id?: string
          created_at?: string
          entity_id?: string | null
          expires_at?: string
          id?: string
          last_used_at?: string | null
          recipient_email?: string
          recipient_name?: string | null
          revoked_at?: string | null
          subject?: string | null
          token_hash?: string
          use_count?: number
          user_id?: string | null
        }
        Relationships: []
      }
      notification_event_aliases: {
        Row: {
          alias: string
          canonical: string
          created_at: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          alias: string
          canonical: string
          created_at?: string
          reason?: string | null
        }
        Update: {
          alias?: string
          canonical?: string
          created_at?: string
          reason?: string | null
        }
        Relationships: []
      }
      notification_templates: {
        Row: {
          body_template: string
          created_at: string
          event_type: string
          id: string
          is_email_enabled: boolean | null
          is_inapp_enabled: boolean
          notify_actor: boolean
          notify_admins: boolean
          notify_related_parties: boolean
          recipient_roles: NonNullable<Json>
          retired_at: string | null
          retired_reason: string | null
          superseded_by: string | null
          title_template: string
        }
        ComputedFields: never
        Insert: {
          body_template: string
          created_at?: string
          event_type: string
          id?: string
          is_email_enabled?: boolean | null
          is_inapp_enabled?: boolean
          notify_actor?: boolean
          notify_admins?: boolean
          notify_related_parties?: boolean
          recipient_roles?: NonNullable<Json>
          retired_at?: string | null
          retired_reason?: string | null
          superseded_by?: string | null
          title_template: string
        }
        Update: {
          body_template?: string
          created_at?: string
          event_type?: string
          id?: string
          is_email_enabled?: boolean | null
          is_inapp_enabled?: boolean
          notify_actor?: boolean
          notify_admins?: boolean
          notify_related_parties?: boolean
          recipient_roles?: NonNullable<Json>
          retired_at?: string | null
          retired_reason?: string | null
          superseded_by?: string | null
          title_template?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: string
          is_read: boolean | null
          link: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          is_read?: boolean | null
          link?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          is_read?: boolean | null
          link?: string | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      org_claim_types: {
        Row: {
          claim_type: string
          config: NonNullable<Json>
          created_at: string
          id: string
          is_enabled: boolean
          org_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          claim_type: string
          config?: NonNullable<Json>
          created_at?: string
          id?: string
          is_enabled?: boolean
          org_id: string
          updated_at?: string
        }
        Update: {
          claim_type?: string
          config?: NonNullable<Json>
          created_at?: string
          id?: string
          is_enabled?: boolean
          org_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_claim_types_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      org_modules: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          module: string
          org_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          module: string
          org_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          module?: string
          org_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_modules_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      org_procedure_prices: {
        Row: {
          created_at: string
          currency: string
          id: string
          is_active: boolean
          notes: string | null
          org_id: string
          preset_id: string
          unit_price: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency?: string
          id?: string
          is_active?: boolean
          notes?: string | null
          org_id: string
          preset_id: string
          unit_price: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          currency?: string
          id?: string
          is_active?: boolean
          notes?: string | null
          org_id?: string
          preset_id?: string
          unit_price?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "org_procedure_prices_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_procedure_prices_preset_id_fkey"
            columns: ["preset_id"]
            isOneToOne: false
            referencedRelation: "presets"
            referencedColumns: ["id"]
          },
        ]
      }
      org_product_prices: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          notes: string | null
          org_id: string
          product_id: string
          unit_price: number
          updated_at: string
          updated_by: string | null
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          notes?: string | null
          org_id: string
          product_id: string
          unit_price: number
          updated_at?: string
          updated_by?: string | null
          variant_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          notes?: string | null
          org_id?: string
          product_id?: string
          unit_price?: number
          updated_at?: string
          updated_by?: string | null
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "org_product_prices_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_product_prices_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_product_prices_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      org_role_backfill: {
        Row: {
          created_at: string
          entity_id: string | null
          id: string
          membership_id: string
          new_role: string | null
          note: string | null
          old_role: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entity_id?: string | null
          id?: string
          membership_id: string
          new_role?: string | null
          note?: string | null
          old_role?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          entity_id?: string | null
          id?: string
          membership_id?: string
          new_role?: string | null
          note?: string | null
          old_role?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      organisations: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          billing_address: string | null
          created_at: string
          credit_expiry_months: number
          default_currency: string | null
          id: string
          invoice_footer: string | null
          invoice_prefix: string | null
          is_default: boolean
          is_internal: boolean
          kind: string
          legal_name: string | null
          name: string
          slug: string | null
          tax_identifier: string | null
          thumbnail_url: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          billing_address?: string | null
          created_at?: string
          credit_expiry_months?: number
          default_currency?: string | null
          id?: string
          invoice_footer?: string | null
          invoice_prefix?: string | null
          is_default?: boolean
          is_internal?: boolean
          kind?: string
          legal_name?: string | null
          name: string
          slug?: string | null
          tax_identifier?: string | null
          thumbnail_url?: string | null
          updated_at?: string
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          billing_address?: string | null
          created_at?: string
          credit_expiry_months?: number
          default_currency?: string | null
          id?: string
          invoice_footer?: string | null
          invoice_prefix?: string | null
          is_default?: boolean
          is_internal?: boolean
          kind?: string
          legal_name?: string | null
          name?: string
          slug?: string | null
          tax_identifier?: string | null
          thumbnail_url?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      party_finance_terms: {
        Row: {
          accrual_grain: string
          advance_refundable_to: string
          approver_entity_id: string | null
          approver_user_id: string | null
          cost_treatment: string
          created_at: string
          credit_expiry_days: number
          flat_percent: number | null
          gst_liability: string
          id: string
          is_active: boolean
          material_attribution: string
          notes: string | null
          org_id: string | null
          party_entity_id: string
          payout_cycle: string
          share_model: string
          tds_percent: number
          tds_timing: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accrual_grain?: string
          advance_refundable_to?: string
          approver_entity_id?: string | null
          approver_user_id?: string | null
          cost_treatment?: string
          created_at?: string
          credit_expiry_days?: number
          flat_percent?: number | null
          gst_liability?: string
          id?: string
          is_active?: boolean
          material_attribution?: string
          notes?: string | null
          org_id?: string | null
          party_entity_id: string
          payout_cycle?: string
          share_model?: string
          tds_percent?: number
          tds_timing?: string
          updated_at?: string
        }
        Update: {
          accrual_grain?: string
          advance_refundable_to?: string
          approver_entity_id?: string | null
          approver_user_id?: string | null
          cost_treatment?: string
          created_at?: string
          credit_expiry_days?: number
          flat_percent?: number | null
          gst_liability?: string
          id?: string
          is_active?: boolean
          material_attribution?: string
          notes?: string | null
          org_id?: string | null
          party_entity_id?: string
          payout_cycle?: string
          share_model?: string
          tds_percent?: number
          tds_timing?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "party_finance_terms_approver_entity_id_fkey"
            columns: ["approver_entity_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "party_finance_terms_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "party_finance_terms_party_entity_id_fkey"
            columns: ["party_entity_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
        ]
      }
      patient_capture_tokens: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          last_used_at: string | null
          patient_id: string
          revoked_at: string | null
          token: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          last_used_at?: string | null
          patient_id: string
          revoked_at?: string | null
          token: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          last_used_at?: string | null
          patient_id?: string
          revoked_at?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "patient_capture_tokens_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      patient_companion_records: {
        Row: {
          asset_id: string | null
          description: string | null
          file_url: string | null
          id: string
          kind: string | null
          mime_type: string | null
          patient_id: string
          revoked_at: string | null
          shared_at: string
          shared_by: string | null
          storage_path: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          asset_id?: string | null
          description?: string | null
          file_url?: string | null
          id?: string
          kind?: string | null
          mime_type?: string | null
          patient_id: string
          revoked_at?: string | null
          shared_at?: string
          shared_by?: string | null
          storage_path?: string | null
          title: string
        }
        Update: {
          asset_id?: string | null
          description?: string | null
          file_url?: string | null
          id?: string
          kind?: string | null
          mime_type?: string | null
          patient_id?: string
          revoked_at?: string | null
          shared_at?: string
          shared_by?: string | null
          storage_path?: string | null
          title?: string
        }
        Relationships: []
      }
      patient_consents: {
        Row: {
          author_id: string | null
          body_html_snapshot: string | null
          created_at: string | null
          editable_html: string | null
          fields_response: Json | null
          finding_ids: NonNullable<Json>
          generated_html: string | null
          id: string
          is_deleted: boolean | null
          patient_id: string
          printed_at: string | null
          printed_by: string | null
          procedure_id: string | null
          signed_at: string | null
          status: string | null
          template_id: string
          treatment_option_id: string | null
          updated_at: string | null
          witness_name: string | null
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          body_html_snapshot?: string | null
          created_at?: string | null
          editable_html?: string | null
          fields_response?: Json | null
          finding_ids?: NonNullable<Json>
          generated_html?: string | null
          id?: string
          is_deleted?: boolean | null
          patient_id: string
          printed_at?: string | null
          printed_by?: string | null
          procedure_id?: string | null
          signed_at?: string | null
          status?: string | null
          template_id: string
          treatment_option_id?: string | null
          updated_at?: string | null
          witness_name?: string | null
        }
        Update: {
          author_id?: string | null
          body_html_snapshot?: string | null
          created_at?: string | null
          editable_html?: string | null
          fields_response?: Json | null
          finding_ids?: NonNullable<Json>
          generated_html?: string | null
          id?: string
          is_deleted?: boolean | null
          patient_id?: string
          printed_at?: string | null
          printed_by?: string | null
          procedure_id?: string | null
          signed_at?: string | null
          status?: string | null
          template_id?: string
          treatment_option_id?: string | null
          updated_at?: string | null
          witness_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "patient_consents_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      patient_notes: {
        Row: {
          author_id: string | null
          body: string
          created_at: string
          id: string
          is_deleted: boolean
          is_edited: boolean
          patient_id: string
          preset_tags: NonNullable<Json>
          retention_days: number | null
          source: string
          source_ref_id: string | null
          tags: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          body: string
          created_at?: string
          id?: string
          is_deleted?: boolean
          is_edited?: boolean
          patient_id: string
          preset_tags?: NonNullable<Json>
          retention_days?: number | null
          source?: string
          source_ref_id?: string | null
          tags?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          author_id?: string | null
          body?: string
          created_at?: string
          id?: string
          is_deleted?: boolean
          is_edited?: boolean
          patient_id?: string
          preset_tags?: NonNullable<Json>
          retention_days?: number | null
          source?: string
          source_ref_id?: string | null
          tags?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "patient_notes_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      patient_portal_actions: {
        Row: {
          action_type: string
          created_at: string
          id: string
          patient_id: string
          payload: NonNullable<Json>
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          action_type: string
          created_at?: string
          id?: string
          patient_id: string
          payload?: NonNullable<Json>
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Update: {
          action_type?: string
          created_at?: string
          id?: string
          patient_id?: string
          payload?: NonNullable<Json>
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "patient_portal_actions_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      patients: {
        Row: {
          archived_at: string | null
          clinic_id: string | null
          clinic_name: string | null
          companion_sections: NonNullable<Json>
          company_id: string | null
          company_name: string | null
          contact_email: string | null
          contact_phone: string | null
          country: string | null
          created_at: string
          doctor_id: string | null
          doctor_name: string | null
          id: string
          lab_id: string | null
          lab_name: string | null
          legal_hold: boolean
          legal_hold_reason: string | null
          patient_age: number | null
          patient_id_label: string | null
          patient_name: string
          patient_sex: string | null
          primary_user_id: string | null
          retention_until: string | null
          secondary_user_id: string | null
          share_token: string | null
          share_token_allow_self_booking: boolean
          share_token_expires_at: string | null
          share_token_pin_hash: string | null
          share_token_pin_set_at: string | null
          share_token_revoked_at: string | null
          thumbnail_url: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          clinic_id?: string | null
          clinic_name?: string | null
          companion_sections?: NonNullable<Json>
          company_id?: string | null
          company_name?: string | null
          contact_email?: string | null
          contact_phone?: string | null
          country?: string | null
          created_at?: string
          doctor_id?: string | null
          doctor_name?: string | null
          id?: string
          lab_id?: string | null
          lab_name?: string | null
          legal_hold?: boolean
          legal_hold_reason?: string | null
          patient_age?: number | null
          patient_id_label?: string | null
          patient_name: string
          patient_sex?: string | null
          primary_user_id?: string | null
          retention_until?: string | null
          secondary_user_id?: string | null
          share_token?: string | null
          share_token_allow_self_booking?: boolean
          share_token_expires_at?: string | null
          share_token_pin_hash?: string | null
          share_token_pin_set_at?: string | null
          share_token_revoked_at?: string | null
          thumbnail_url?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          archived_at?: string | null
          clinic_id?: string | null
          clinic_name?: string | null
          companion_sections?: NonNullable<Json>
          company_id?: string | null
          company_name?: string | null
          contact_email?: string | null
          contact_phone?: string | null
          country?: string | null
          created_at?: string
          doctor_id?: string | null
          doctor_name?: string | null
          id?: string
          lab_id?: string | null
          lab_name?: string | null
          legal_hold?: boolean
          legal_hold_reason?: string | null
          patient_age?: number | null
          patient_id_label?: string | null
          patient_name?: string
          patient_sex?: string | null
          primary_user_id?: string | null
          retention_until?: string | null
          secondary_user_id?: string | null
          share_token?: string | null
          share_token_allow_self_booking?: boolean
          share_token_expires_at?: string | null
          share_token_pin_hash?: string | null
          share_token_pin_set_at?: string | null
          share_token_revoked_at?: string | null
          thumbnail_url?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "patients_clinic_id_fkey"
            columns: ["clinic_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "patients_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "patients_doctor_id_fkey"
            columns: ["doctor_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "patients_lab_id_fkey"
            columns: ["lab_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
        ]
      }
      permissions: {
        Row: {
          action: string
          created_at: string
          description: string | null
          id: string
          module: string
          resource: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          description?: string | null
          id?: string
          module: string
          resource?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          description?: string | null
          id?: string
          module?: string
          resource?: string | null
        }
        Relationships: []
      }
      personal_blocks: {
        Row: {
          created_at: string
          ends_at: string
          id: string
          owner_user_id: string
          reason: string | null
          starts_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          ends_at: string
          id?: string
          owner_user_id?: string
          reason?: string | null
          starts_at: string
        }
        Update: {
          created_at?: string
          ends_at?: string
          id?: string
          owner_user_id?: string
          reason?: string | null
          starts_at?: string
        }
        Relationships: []
      }
      phases: {
        Row: {
          case_request_item_id: string | null
          created_at: string
          description: string | null
          guest_remark_cap: number | null
          guest_remarks_enabled: boolean
          id: string
          is_deleted: boolean | null
          patient_id: string
          phase_name: string
          phase_order: number
          preset_tags: NonNullable<Json>
          share_token: string | null
          share_token_expires_at: string | null
          share_token_pin_hash: string | null
          share_token_pin_set_at: string | null
          share_token_revoked_at: string | null
          status: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          case_request_item_id?: string | null
          created_at?: string
          description?: string | null
          guest_remark_cap?: number | null
          guest_remarks_enabled?: boolean
          id?: string
          is_deleted?: boolean | null
          patient_id: string
          phase_name: string
          phase_order?: number
          preset_tags?: NonNullable<Json>
          share_token?: string | null
          share_token_expires_at?: string | null
          share_token_pin_hash?: string | null
          share_token_pin_set_at?: string | null
          share_token_revoked_at?: string | null
          status?: string | null
          updated_at?: string
        }
        Update: {
          case_request_item_id?: string | null
          created_at?: string
          description?: string | null
          guest_remark_cap?: number | null
          guest_remarks_enabled?: boolean
          id?: string
          is_deleted?: boolean | null
          patient_id?: string
          phase_name?: string
          phase_order?: number
          preset_tags?: NonNullable<Json>
          share_token?: string | null
          share_token_expires_at?: string | null
          share_token_pin_hash?: string | null
          share_token_pin_set_at?: string | null
          share_token_revoked_at?: string | null
          status?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "phases_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_embed_tokens: {
        Row: {
          created_at: string
          embed_id: string
          expires_at: string
          minted_for: string | null
          share_token: string | null
          token: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          embed_id: string
          expires_at: string
          minted_for?: string | null
          share_token?: string | null
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          embed_id?: string
          expires_at?: string
          minted_for?: string | null
          share_token?: string | null
          token?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "plan_embed_tokens_embed_id_fkey"
            columns: ["embed_id"]
            isOneToOne: false
            referencedRelation: "plan_embeds"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_embeds: {
        Row: {
          aspect: string
          created_at: string
          created_by: string | null
          id: string
          label: string | null
          mask_corners: NonNullable<Json>
          plan_id: string
          section_key: string
          updated_at: string
          url: string
        }
        ComputedFields: never
        Insert: {
          aspect?: string
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string | null
          mask_corners?: NonNullable<Json>
          plan_id: string
          section_key: string
          updated_at?: string
          url: string
        }
        Update: {
          aspect?: string
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string | null
          mask_corners?: NonNullable<Json>
          plan_id?: string
          section_key?: string
          updated_at?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "plan_embeds_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "treatment_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_remarks: {
        Row: {
          attachments: Json | null
          created_at: string
          guest_email: string | null
          guest_ip: string | null
          guest_location: string | null
          guest_name: string | null
          guest_phone: string | null
          id: string
          is_guest: boolean
          plan_id: string
          remark_text: string
          share_token: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          attachments?: Json | null
          created_at?: string
          guest_email?: string | null
          guest_ip?: string | null
          guest_location?: string | null
          guest_name?: string | null
          guest_phone?: string | null
          id?: string
          is_guest?: boolean
          plan_id: string
          remark_text: string
          share_token?: string | null
          user_id?: string | null
        }
        Update: {
          attachments?: Json | null
          created_at?: string
          guest_email?: string | null
          guest_ip?: string | null
          guest_location?: string | null
          guest_name?: string | null
          guest_phone?: string | null
          id?: string
          is_guest?: boolean
          plan_id?: string
          remark_text?: string
          share_token?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "plan_remarks_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "treatment_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_sections: {
        Row: {
          caption: string | null
          created_at: string
          data_json: Json | null
          element_id: string | null
          file_url: string | null
          id: string
          plan_id: string
          preset_tags: NonNullable<Json>
          section_type: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          caption?: string | null
          created_at?: string
          data_json?: Json | null
          element_id?: string | null
          file_url?: string | null
          id?: string
          plan_id: string
          preset_tags?: NonNullable<Json>
          section_type: string
          sort_order?: number
        }
        Update: {
          caption?: string | null
          created_at?: string
          data_json?: Json | null
          element_id?: string | null
          file_url?: string | null
          id?: string
          plan_id?: string
          preset_tags?: NonNullable<Json>
          section_type?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "plan_sections_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "treatment_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      preset_sections: {
        Row: {
          active: boolean
          created_at: string
          description: string | null
          id: string
          key: string
          label: string
          parent_id: string | null
          scope: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          description?: string | null
          id?: string
          key: string
          label: string
          parent_id?: string | null
          scope: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          description?: string | null
          id?: string
          key?: string
          label?: string
          parent_id?: string | null
          scope?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "preset_sections_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "preset_sections"
            referencedColumns: ["id"]
          },
        ]
      }
      preset_versions: {
        Row: {
          changed_at: string
          changed_by: string | null
          id: string
          preset_id: string
          snapshot: NonNullable<Json>
          version: number
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          preset_id: string
          snapshot: NonNullable<Json>
          version: number
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          preset_id?: string
          snapshot?: NonNullable<Json>
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "preset_versions_preset_id_fkey"
            columns: ["preset_id"]
            isOneToOne: false
            referencedRelation: "presets"
            referencedColumns: ["id"]
          },
        ]
      }
      presets: {
        Row: {
          active: boolean
          aliases: string[] | null
          applicable_modules: string[]
          applies_to: Json | null
          category: string | null
          code: string | null
          company_id: string | null
          created_at: string
          currency: string
          deleted_at: string | null
          deleted_by: string | null
          description: string | null
          discount_type: string | null
          discount_value: number | null
          fee_usd: number | null
          fields: Json | null
          followup_preset_ids: string[] | null
          id: string
          is_deleted: boolean
          long_note_template: string | null
          mappings: NonNullable<Json>
          name: string
          parent_id: string | null
          remarks_template: string | null
          scope: string | null
          search_tsv: unknown
          section: string | null
          sort_order: number | null
          specialty: string | null
          specialty_group: string | null
          subcategory: string | null
          subsection: string | null
          tax_rate: number | null
          type: string | null
          unit: string | null
          unit_price: number | null
          user_id: string | null
          version: number | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          aliases?: string[] | null
          applicable_modules?: string[]
          applies_to?: Json | null
          category?: string | null
          code?: string | null
          company_id?: string | null
          created_at?: string
          currency?: string
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          discount_type?: string | null
          discount_value?: number | null
          fee_usd?: number | null
          fields?: Json | null
          followup_preset_ids?: string[] | null
          id?: string
          is_deleted?: boolean
          long_note_template?: string | null
          mappings?: NonNullable<Json>
          name: string
          parent_id?: string | null
          remarks_template?: string | null
          scope?: string | null
          search_tsv?: unknown
          section?: string | null
          sort_order?: number | null
          specialty?: string | null
          specialty_group?: string | null
          subcategory?: string | null
          subsection?: string | null
          tax_rate?: number | null
          type?: string | null
          unit?: string | null
          unit_price?: number | null
          user_id?: string | null
          version?: number | null
        }
        Update: {
          active?: boolean
          aliases?: string[] | null
          applicable_modules?: string[]
          applies_to?: Json | null
          category?: string | null
          code?: string | null
          company_id?: string | null
          created_at?: string
          currency?: string
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          discount_type?: string | null
          discount_value?: number | null
          fee_usd?: number | null
          fields?: Json | null
          followup_preset_ids?: string[] | null
          id?: string
          is_deleted?: boolean
          long_note_template?: string | null
          mappings?: NonNullable<Json>
          name?: string
          parent_id?: string | null
          remarks_template?: string | null
          scope?: string | null
          search_tsv?: unknown
          section?: string | null
          sort_order?: number | null
          specialty?: string | null
          specialty_group?: string | null
          subcategory?: string | null
          subsection?: string | null
          tax_rate?: number | null
          type?: string | null
          unit?: string | null
          unit_price?: number | null
          user_id?: string | null
          version?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "presets_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "presets"
            referencedColumns: ["id"]
          },
        ]
      }
      procedure_records: {
        Row: {
          anesthesia_type: string | null
          appointment_id: string | null
          assistant_id: string | null
          billing_status: string | null
          completed_at: string | null
          completed_by: string | null
          created_at: string | null
          end_time: string | null
          fee: number | null
          finding_id: string | null
          id: string
          invoice_id: string | null
          is_deleted: boolean | null
          linked_finding_ids: NonNullable<Json>
          materials_used: Json | null
          notes: string | null
          patient_id: string
          performed_by_entity_id: string | null
          preset_id: string | null
          procedure_code: string | null
          procedure_name: string
          provider_id: string | null
          quadrant: string | null
          scope_kind: string
          scope_tokens: NonNullable<Json>
          start_time: string | null
          status: string | null
          surface: string | null
          tooth_numbers: string[] | null
          treatment_option_id: string | null
          updated_at: string
          visit_id: string | null
        }
        ComputedFields: never
        Insert: {
          anesthesia_type?: string | null
          appointment_id?: string | null
          assistant_id?: string | null
          billing_status?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string | null
          end_time?: string | null
          fee?: number | null
          finding_id?: string | null
          id?: string
          invoice_id?: string | null
          is_deleted?: boolean | null
          linked_finding_ids?: NonNullable<Json>
          materials_used?: Json | null
          notes?: string | null
          patient_id: string
          performed_by_entity_id?: string | null
          preset_id?: string | null
          procedure_code?: string | null
          procedure_name: string
          provider_id?: string | null
          quadrant?: string | null
          scope_kind?: string
          scope_tokens?: NonNullable<Json>
          start_time?: string | null
          status?: string | null
          surface?: string | null
          tooth_numbers?: string[] | null
          treatment_option_id?: string | null
          updated_at?: string
          visit_id?: string | null
        }
        Update: {
          anesthesia_type?: string | null
          appointment_id?: string | null
          assistant_id?: string | null
          billing_status?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string | null
          end_time?: string | null
          fee?: number | null
          finding_id?: string | null
          id?: string
          invoice_id?: string | null
          is_deleted?: boolean | null
          linked_finding_ids?: NonNullable<Json>
          materials_used?: Json | null
          notes?: string | null
          patient_id?: string
          performed_by_entity_id?: string | null
          preset_id?: string | null
          procedure_code?: string | null
          procedure_name?: string
          provider_id?: string | null
          quadrant?: string | null
          scope_kind?: string
          scope_tokens?: NonNullable<Json>
          start_time?: string | null
          status?: string | null
          surface?: string | null
          tooth_numbers?: string[] | null
          treatment_option_id?: string | null
          updated_at?: string
          visit_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "procedure_records_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "procedure_records_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "procedure_records_performed_by_entity_id_fkey"
            columns: ["performed_by_entity_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "procedure_records_preset_id_fkey"
            columns: ["preset_id"]
            isOneToOne: false
            referencedRelation: "presets"
            referencedColumns: ["id"]
          },
        ]
      }
      product_categories: {
        Row: {
          created_at: string
          id: string
          image_url: string | null
          is_active: boolean
          name: string
          parent_id: string | null
          slug: string | null
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          image_url?: string | null
          is_active?: boolean
          name: string
          parent_id?: string | null
          slug?: string | null
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          image_url?: string | null
          is_active?: boolean
          name?: string
          parent_id?: string | null
          slug?: string | null
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_categories_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "product_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      product_variants: {
        Row: {
          attributes: NonNullable<Json>
          created_at: string
          description: string | null
          freight_override: number | null
          id: string
          images: string[]
          inventory_item_id: string | null
          is_active: boolean
          name: string
          price_override: number | null
          product_id: string
          sku: string | null
          sort_order: number
          stock_qty: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attributes?: NonNullable<Json>
          created_at?: string
          description?: string | null
          freight_override?: number | null
          id?: string
          images?: string[]
          inventory_item_id?: string | null
          is_active?: boolean
          name: string
          price_override?: number | null
          product_id: string
          sku?: string | null
          sort_order?: number
          stock_qty?: number | null
          updated_at?: string
        }
        Update: {
          attributes?: NonNullable<Json>
          created_at?: string
          description?: string | null
          freight_override?: number | null
          id?: string
          images?: string[]
          inventory_item_id?: string | null
          is_active?: boolean
          name?: string
          price_override?: number | null
          product_id?: string
          sku?: string | null
          sort_order?: number
          stock_qty?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_variants_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_variants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      production_batches: {
        Row: {
          batch_no: number
          created_at: string
          created_by: string | null
          dispatched_count: number
          id: string
          jaw: string
          notes: string | null
          patient_id: string | null
          plan_id: string | null
          planned_count: number
          produced_count: number
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          batch_no?: number
          created_at?: string
          created_by?: string | null
          dispatched_count?: number
          id?: string
          jaw: string
          notes?: string | null
          patient_id?: string | null
          plan_id?: string | null
          planned_count?: number
          produced_count?: number
          status?: string
          updated_at?: string
        }
        Update: {
          batch_no?: number
          created_at?: string
          created_by?: string | null
          dispatched_count?: number
          id?: string
          jaw?: string
          notes?: string | null
          patient_id?: string | null
          plan_id?: string | null
          planned_count?: number
          produced_count?: number
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "production_batches_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_batches_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "treatment_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      production_jobs: {
        Row: {
          actual_ship_date: string | null
          arch: string
          assigned_designer: string | null
          assigned_technician: string | null
          batch_id: string | null
          case_request_id: string | null
          clinical_notes: string | null
          created_at: string
          created_by: string | null
          current_stage: string | null
          display_id: string | null
          due_date: string | null
          expected_ship_date: string | null
          id: string
          inherited_from_event_id: string | null
          is_deleted: boolean | null
          job_type: string
          lower_aligner_count: number | null
          material: string | null
          notes: string | null
          patient_id: string | null
          phase_id: string | null
          priority: string
          production_batch_id: string | null
          stage_count: number
          status: string
          tooth_selection: Json | null
          treatment_plan_id: string | null
          updated_at: string
          upper_aligner_count: number | null
        }
        ComputedFields: never
        Insert: {
          actual_ship_date?: string | null
          arch?: string
          assigned_designer?: string | null
          assigned_technician?: string | null
          batch_id?: string | null
          case_request_id?: string | null
          clinical_notes?: string | null
          created_at?: string
          created_by?: string | null
          current_stage?: string | null
          display_id?: string | null
          due_date?: string | null
          expected_ship_date?: string | null
          id?: string
          inherited_from_event_id?: string | null
          is_deleted?: boolean | null
          job_type?: string
          lower_aligner_count?: number | null
          material?: string | null
          notes?: string | null
          patient_id?: string | null
          phase_id?: string | null
          priority?: string
          production_batch_id?: string | null
          stage_count?: number
          status?: string
          tooth_selection?: Json | null
          treatment_plan_id?: string | null
          updated_at?: string
          upper_aligner_count?: number | null
        }
        Update: {
          actual_ship_date?: string | null
          arch?: string
          assigned_designer?: string | null
          assigned_technician?: string | null
          batch_id?: string | null
          case_request_id?: string | null
          clinical_notes?: string | null
          created_at?: string
          created_by?: string | null
          current_stage?: string | null
          display_id?: string | null
          due_date?: string | null
          expected_ship_date?: string | null
          id?: string
          inherited_from_event_id?: string | null
          is_deleted?: boolean | null
          job_type?: string
          lower_aligner_count?: number | null
          material?: string | null
          notes?: string | null
          patient_id?: string | null
          phase_id?: string | null
          priority?: string
          production_batch_id?: string | null
          stage_count?: number
          status?: string
          tooth_selection?: Json | null
          treatment_plan_id?: string | null
          updated_at?: string
          upper_aligner_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "production_jobs_case_request_id_fkey"
            columns: ["case_request_id"]
            isOneToOne: false
            referencedRelation: "case_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_jobs_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_jobs_phase_id_fkey"
            columns: ["phase_id"]
            isOneToOne: false
            referencedRelation: "phases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_jobs_production_batch_id_fkey"
            columns: ["production_batch_id"]
            isOneToOne: false
            referencedRelation: "production_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_jobs_treatment_plan_id_fkey"
            columns: ["treatment_plan_id"]
            isOneToOne: false
            referencedRelation: "treatment_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      production_stages: {
        Row: {
          completed_at: string | null
          completed_by: string | null
          created_at: string
          id: string
          job_id: string
          notes: string | null
          qc_status: string | null
          stage_name: string
          stage_order: number
          started_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          job_id: string
          notes?: string | null
          qc_status?: string | null
          stage_name: string
          stage_order?: number
          started_at?: string | null
          status?: string
        }
        Update: {
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          job_id?: string
          notes?: string | null
          qc_status?: string | null
          stage_name?: string
          stage_order?: number
          started_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "production_stages_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "production_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          base_price: number
          category_id: string | null
          created_at: string
          description: string | null
          freight_per_unit: number
          id: string
          images: NonNullable<Json>
          is_active: boolean
          kind: string
          name: string
          sort_order: number
          tax_rule: NonNullable<Json>
          updated_at: string
          visible_org_ids: string[] | null
        }
        ComputedFields: never
        Insert: {
          base_price?: number
          category_id?: string | null
          created_at?: string
          description?: string | null
          freight_per_unit?: number
          id?: string
          images?: NonNullable<Json>
          is_active?: boolean
          kind?: string
          name: string
          sort_order?: number
          tax_rule?: NonNullable<Json>
          updated_at?: string
          visible_org_ids?: string[] | null
        }
        Update: {
          base_price?: number
          category_id?: string | null
          created_at?: string
          description?: string | null
          freight_per_unit?: number
          id?: string
          images?: NonNullable<Json>
          is_active?: boolean
          kind?: string
          name?: string
          sort_order?: number
          tax_rule?: NonNullable<Json>
          updated_at?: string
          visible_org_ids?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "product_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          clinic_name: string | null
          country: string | null
          created_at: string
          display_name: string | null
          email: string | null
          is_internal: boolean
          thumbnail_url: string | null
          timezone: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          clinic_name?: string | null
          country?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          is_internal?: boolean
          thumbnail_url?: string | null
          timezone?: string
          user_id: string
        }
        Update: {
          clinic_name?: string | null
          country?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          is_internal?: boolean
          thumbnail_url?: string | null
          timezone?: string
          user_id?: string
        }
        Relationships: []
      }
      provider_booking_settings: {
        Row: {
          day_end_minute: number
          day_start_minute: number
          default_appt_duration: number
          default_appt_type: string
          horizon_days: number
          lead_time_minutes: number
          slot_minutes: number
          timezone: string | null
          updated_at: string
          updated_by: string | null
          user_id: string
          weekdays: number[]
        }
        ComputedFields: never
        Insert: {
          day_end_minute?: number
          day_start_minute?: number
          default_appt_duration?: number
          default_appt_type?: string
          horizon_days?: number
          lead_time_minutes?: number
          slot_minutes?: number
          timezone?: string | null
          updated_at?: string
          updated_by?: string | null
          user_id: string
          weekdays?: number[]
        }
        Update: {
          day_end_minute?: number
          day_start_minute?: number
          default_appt_duration?: number
          default_appt_type?: string
          horizon_days?: number
          lead_time_minutes?: number
          slot_minutes?: number
          timezone?: string | null
          updated_at?: string
          updated_by?: string | null
          user_id?: string
          weekdays?: number[]
        }
        Relationships: []
      }
      provider_booking_tokens: {
        Row: {
          created_at: string
          created_by: string | null
          duration_minutes: number
          expires_at: string | null
          id: string
          label: string | null
          lookahead_days: number
          pin_hash: string | null
          provider_id: string
          revoked_at: string | null
          slot_end_hour: number
          slot_start_hour: number
          token: string
          weekdays: number[]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          duration_minutes?: number
          expires_at?: string | null
          id?: string
          label?: string | null
          lookahead_days?: number
          pin_hash?: string | null
          provider_id: string
          revoked_at?: string | null
          slot_end_hour?: number
          slot_start_hour?: number
          token?: string
          weekdays?: number[]
        }
        Update: {
          created_at?: string
          created_by?: string | null
          duration_minutes?: number
          expires_at?: string | null
          id?: string
          label?: string | null
          lookahead_days?: number
          pin_hash?: string | null
          provider_id?: string
          revoked_at?: string | null
          slot_end_hour?: number
          slot_start_hour?: number
          token?: string
          weekdays?: number[]
        }
        Relationships: []
      }
      purchase_request_lines: {
        Row: {
          category: string
          created_at: string
          id: string
          item_id: string | null
          item_name: string
          line_total: number
          notes: string | null
          qty: number
          request_id: string
          unit: string
          unit_cost: number
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          id?: string
          item_id?: string | null
          item_name: string
          line_total?: number
          notes?: string | null
          qty?: number
          request_id: string
          unit?: string
          unit_cost?: number
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          item_id?: string | null
          item_name?: string
          line_total?: number
          notes?: string | null
          qty?: number
          request_id?: string
          unit?: string
          unit_cost?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_request_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_request_lines_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "purchase_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_requests: {
        Row: {
          created_at: string
          currency: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          estimated_total: number
          estimated_total_usd: number | null
          fx_rate: number | null
          id: string
          is_deleted: boolean
          ordered_at: string | null
          ordered_by: string | null
          org_id: string | null
          purpose: string | null
          received_at: string | null
          received_by: string | null
          request_no: string | null
          requested_by: string | null
          requester_note: string | null
          status: string
          submitted_at: string | null
          supplier: string | null
          updated_at: string
          urgency: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          estimated_total?: number
          estimated_total_usd?: number | null
          fx_rate?: number | null
          id?: string
          is_deleted?: boolean
          ordered_at?: string | null
          ordered_by?: string | null
          org_id?: string | null
          purpose?: string | null
          received_at?: string | null
          received_by?: string | null
          request_no?: string | null
          requested_by?: string | null
          requester_note?: string | null
          status?: string
          submitted_at?: string | null
          supplier?: string | null
          updated_at?: string
          urgency?: string
        }
        Update: {
          created_at?: string
          currency?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          estimated_total?: number
          estimated_total_usd?: number | null
          fx_rate?: number | null
          id?: string
          is_deleted?: boolean
          ordered_at?: string | null
          ordered_by?: string | null
          org_id?: string | null
          purpose?: string | null
          received_at?: string | null
          received_by?: string | null
          request_no?: string | null
          requested_by?: string | null
          requester_note?: string | null
          status?: string
          submitted_at?: string | null
          supplier?: string | null
          updated_at?: string
          urgency?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_requests_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      quick_capture_attachments: {
        Row: {
          capture_id: string
          created_at: string
          file_name: string | null
          file_size: number | null
          file_type: string | null
          file_url: string
          id: string
        }
        ComputedFields: never
        Insert: {
          capture_id: string
          created_at?: string
          file_name?: string | null
          file_size?: number | null
          file_type?: string | null
          file_url: string
          id?: string
        }
        Update: {
          capture_id?: string
          created_at?: string
          file_name?: string | null
          file_size?: number | null
          file_type?: string | null
          file_url?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quick_capture_attachments_capture_id_fkey"
            columns: ["capture_id"]
            isOneToOne: false
            referencedRelation: "quick_captures"
            referencedColumns: ["id"]
          },
        ]
      }
      quick_captures: {
        Row: {
          applied_at: string | null
          applied_blocks: NonNullable<Json>
          applied_by: string | null
          applied_outputs: NonNullable<Json>
          attached_to: Json | null
          body_text: string | null
          captured_at: string | null
          created_at: string
          event_group_id: string
          event_name: string | null
          id: string
          is_deleted: boolean
          labels: string[]
          status: string
          suggested_patient_id: string | null
          teeth: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string | null
          applied_blocks?: NonNullable<Json>
          applied_by?: string | null
          applied_outputs?: NonNullable<Json>
          attached_to?: Json | null
          body_text?: string | null
          captured_at?: string | null
          created_at?: string
          event_group_id?: string
          event_name?: string | null
          id?: string
          is_deleted?: boolean
          labels?: string[]
          status?: string
          suggested_patient_id?: string | null
          teeth?: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          applied_at?: string | null
          applied_blocks?: NonNullable<Json>
          applied_by?: string | null
          applied_outputs?: NonNullable<Json>
          attached_to?: Json | null
          body_text?: string | null
          captured_at?: string | null
          created_at?: string
          event_group_id?: string
          event_name?: string | null
          id?: string
          is_deleted?: boolean
          labels?: string[]
          status?: string
          suggested_patient_id?: string | null
          teeth?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      receipts: {
        Row: {
          amount: number
          amount_base: number | null
          created_at: string
          currency_local: string | null
          deleted_at: string | null
          deleted_by: string | null
          fx_rate: number | null
          id: string
          idempotency_key: string | null
          invoice_id: string
          is_deleted: boolean
          notes: string | null
          payment_date: string
          payment_method: string
          receipt_url: string | null
          reference_number: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          amount_base?: number | null
          created_at?: string
          currency_local?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          fx_rate?: number | null
          id?: string
          idempotency_key?: string | null
          invoice_id: string
          is_deleted?: boolean
          notes?: string | null
          payment_date: string
          payment_method?: string
          receipt_url?: string | null
          reference_number?: string | null
        }
        Update: {
          amount?: number
          amount_base?: number | null
          created_at?: string
          currency_local?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          fx_rate?: number | null
          id?: string
          idempotency_key?: string | null
          invoice_id?: string
          is_deleted?: boolean
          notes?: string | null
          payment_date?: string
          payment_method?: string
          receipt_url?: string | null
          reference_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "receipts_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      remark_reactions: {
        Row: {
          created_at: string
          emoji: string
          id: string
          remark_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          id?: string
          remark_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          emoji?: string
          id?: string
          remark_id?: string
          user_id?: string
        }
        Relationships: []
      }
      report_presets: {
        Row: {
          created_at: string
          id: string
          is_shared: boolean
          name: string
          owner_id: string
          spec: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_shared?: boolean
          name: string
          owner_id: string
          spec?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_shared?: boolean
          name?: string
          owner_id?: string
          spec?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      role_permissions: {
        Row: {
          created_at: string
          id: string
          permission_id: string
          resource: string | null
          role: string
          scope: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          permission_id: string
          resource?: string | null
          role: string
          scope?: string
        }
        Update: {
          created_at?: string
          id?: string
          permission_id?: string
          resource?: string | null
          role?: string
          scope?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_permission_id_fkey"
            columns: ["permission_id"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["id"]
          },
        ]
      }
      settings_entities: {
        Row: {
          address: string | null
          city: string | null
          contact_person: string | null
          country: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          email: string | null
          entity_code: string | null
          entity_name: string
          entity_type: string
          gst_number: string | null
          id: string
          is_deleted: boolean | null
          is_tenant: boolean
          is_vendor: boolean
          notes: string | null
          org_id: string | null
          phone: string | null
          state: string | null
          thumbnail_url: string | null
          timezone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          city?: string | null
          contact_person?: string | null
          country?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          email?: string | null
          entity_code?: string | null
          entity_name: string
          entity_type: string
          gst_number?: string | null
          id?: string
          is_deleted?: boolean | null
          is_tenant?: boolean
          is_vendor?: boolean
          notes?: string | null
          org_id?: string | null
          phone?: string | null
          state?: string | null
          thumbnail_url?: string | null
          timezone?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          city?: string | null
          contact_person?: string | null
          country?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          email?: string | null
          entity_code?: string | null
          entity_name?: string
          entity_type?: string
          gst_number?: string | null
          id?: string
          is_deleted?: boolean | null
          is_tenant?: boolean
          is_vendor?: boolean
          notes?: string | null
          org_id?: string | null
          phone?: string | null
          state?: string | null
          thumbnail_url?: string | null
          timezone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "settings_entities_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      share_link_views: {
        Row: {
          id: string
          ip_hash: string | null
          patient_id: string | null
          referrer: string | null
          token: string
          token_type: string
          user_agent: string | null
          viewed_at: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          ip_hash?: string | null
          patient_id?: string | null
          referrer?: string | null
          token: string
          token_type: string
          user_agent?: string | null
          viewed_at?: string
        }
        Update: {
          id?: string
          ip_hash?: string | null
          patient_id?: string | null
          referrer?: string | null
          token?: string
          token_type?: string
          user_agent?: string | null
          viewed_at?: string
        }
        Relationships: []
      }
      shipments: {
        Row: {
          client_visible: boolean
          cost_base_currency: string
          cost_currency: string
          cost_fx_rate: number | null
          courier_name: string | null
          created_at: string
          created_by: string | null
          delivery_date: string | null
          destination_address: string | null
          expense_id: string | null
          id: string
          is_billable: boolean
          is_deleted: boolean | null
          job_ids: string[]
          notes: string | null
          patient_id: string | null
          recipient_name: string | null
          recipient_phone: string | null
          ship_date: string | null
          shipping_cost: number
          status: string
          tracking_number: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          client_visible?: boolean
          cost_base_currency?: string
          cost_currency?: string
          cost_fx_rate?: number | null
          courier_name?: string | null
          created_at?: string
          created_by?: string | null
          delivery_date?: string | null
          destination_address?: string | null
          expense_id?: string | null
          id?: string
          is_billable?: boolean
          is_deleted?: boolean | null
          job_ids?: string[]
          notes?: string | null
          patient_id?: string | null
          recipient_name?: string | null
          recipient_phone?: string | null
          ship_date?: string | null
          shipping_cost?: number
          status?: string
          tracking_number?: string | null
          updated_at?: string
        }
        Update: {
          client_visible?: boolean
          cost_base_currency?: string
          cost_currency?: string
          cost_fx_rate?: number | null
          courier_name?: string | null
          created_at?: string
          created_by?: string | null
          delivery_date?: string | null
          destination_address?: string | null
          expense_id?: string | null
          id?: string
          is_billable?: boolean
          is_deleted?: boolean | null
          job_ids?: string[]
          notes?: string | null
          patient_id?: string | null
          recipient_name?: string | null
          recipient_phone?: string | null
          ship_date?: string | null
          shipping_cost?: number
          status?: string
          tracking_number?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shipments_expense_id_fkey"
            columns: ["expense_id"]
            isOneToOne: false
            referencedRelation: "expenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shipments_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_item_requests: {
        Row: {
          admin_notes: string | null
          approved_product_id: string | null
          archived_at: string | null
          archived_by: string | null
          batch_id: string
          created_at: string
          currency: string
          description: string | null
          expected_price: number | null
          id: string
          images: string[]
          item_name: string
          note: string | null
          org_id: string | null
          quantity: number
          reference_urls: string[]
          requested_by: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          suggested_category_id: string | null
          suggested_category_name: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_notes?: string | null
          approved_product_id?: string | null
          archived_at?: string | null
          archived_by?: string | null
          batch_id: string
          created_at?: string
          currency?: string
          description?: string | null
          expected_price?: number | null
          id?: string
          images?: string[]
          item_name: string
          note?: string | null
          org_id?: string | null
          quantity?: number
          reference_urls?: string[]
          requested_by: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          suggested_category_id?: string | null
          suggested_category_name?: string | null
          updated_at?: string
        }
        Update: {
          admin_notes?: string | null
          approved_product_id?: string | null
          archived_at?: string | null
          archived_by?: string | null
          batch_id?: string
          created_at?: string
          currency?: string
          description?: string | null
          expected_price?: number | null
          id?: string
          images?: string[]
          item_name?: string
          note?: string | null
          org_id?: string | null
          quantity?: number
          reference_urls?: string[]
          requested_by?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          suggested_category_id?: string | null
          suggested_category_name?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_item_requests_approved_product_id_fkey"
            columns: ["approved_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_item_requests_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_item_requests_suggested_category_id_fkey"
            columns: ["suggested_category_id"]
            isOneToOne: false
            referencedRelation: "product_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_links: {
        Row: {
          created_at: string
          created_by: string
          expires_at: string
          id: string
          max_uses: number
          note: string | null
          pin_hash: string | null
          recipient_email: string | null
          recipient_name: string
          revoked_at: string | null
          token_hash: string
          token_prefix: string
          uses: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          expires_at: string
          id?: string
          max_uses?: number
          note?: string | null
          pin_hash?: string | null
          recipient_email?: string | null
          recipient_name: string
          revoked_at?: string | null
          token_hash: string
          token_prefix: string
          uses?: number
        }
        Update: {
          created_at?: string
          created_by?: string
          expires_at?: string
          id?: string
          max_uses?: number
          note?: string | null
          pin_hash?: string | null
          recipient_email?: string | null
          recipient_name?: string
          revoked_at?: string | null
          token_hash?: string
          token_prefix?: string
          uses?: number
        }
        Relationships: []
      }
      shop_order_receipts: {
        Row: {
          created_at: string
          estimate_id: string
          id: string
          lines_received: number
          org_id: string
          received_by: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          estimate_id: string
          id?: string
          lines_received?: number
          org_id: string
          received_by: string
        }
        Update: {
          created_at?: string
          estimate_id?: string
          id?: string
          lines_received?: number
          org_id?: string
          received_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_order_receipts_estimate_id_fkey"
            columns: ["estimate_id"]
            isOneToOne: true
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_order_receipts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      signed_consents: {
        Row: {
          asp_provider: string | null
          asp_reference: string | null
          consent_id: string | null
          content_hash: string
          created_at: string
          guardian_id_proof: string | null
          guardian_name: string | null
          guardian_phone: string | null
          guardian_relationship: string | null
          id: string
          otp_method: string | null
          otp_verified_at: string | null
          patient_id: string
          patient_is_minor: boolean
          rendered_html: string
          signature_image_url: string | null
          signed_at: string
          signed_by: string | null
          signed_by_guardian: boolean
          signed_ip: string | null
          signed_ua: string | null
          signer_email: string | null
          signer_name: string
          signer_phone: string | null
          template_id: string | null
          template_name: string
          tier: number
          witness_name: string | null
        }
        ComputedFields: never
        Insert: {
          asp_provider?: string | null
          asp_reference?: string | null
          consent_id?: string | null
          content_hash: string
          created_at?: string
          guardian_id_proof?: string | null
          guardian_name?: string | null
          guardian_phone?: string | null
          guardian_relationship?: string | null
          id?: string
          otp_method?: string | null
          otp_verified_at?: string | null
          patient_id: string
          patient_is_minor?: boolean
          rendered_html: string
          signature_image_url?: string | null
          signed_at?: string
          signed_by?: string | null
          signed_by_guardian?: boolean
          signed_ip?: string | null
          signed_ua?: string | null
          signer_email?: string | null
          signer_name: string
          signer_phone?: string | null
          template_id?: string | null
          template_name: string
          tier?: number
          witness_name?: string | null
        }
        Update: {
          asp_provider?: string | null
          asp_reference?: string | null
          consent_id?: string | null
          content_hash?: string
          created_at?: string
          guardian_id_proof?: string | null
          guardian_name?: string | null
          guardian_phone?: string | null
          guardian_relationship?: string | null
          id?: string
          otp_method?: string | null
          otp_verified_at?: string | null
          patient_id?: string
          patient_is_minor?: boolean
          rendered_html?: string
          signature_image_url?: string | null
          signed_at?: string
          signed_by?: string | null
          signed_by_guardian?: boolean
          signed_ip?: string | null
          signed_ua?: string | null
          signer_email?: string | null
          signer_name?: string
          signer_phone?: string | null
          template_id?: string | null
          template_name?: string
          tier?: number
          witness_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "signed_consents_consent_id_fkey"
            columns: ["consent_id"]
            isOneToOne: false
            referencedRelation: "patient_consents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signed_consents_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signed_consents_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "consent_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      signup_requests: {
        Row: {
          address: string
          admin_notes: string | null
          assigned_company_id: string | null
          assigned_role: string | null
          city: string
          created_at: string
          created_user_id: string | null
          email: string
          full_name: string
          id: string
          info_request_count: number
          info_request_message: string | null
          ip_hash: string | null
          notes: string | null
          organization: string | null
          phone_country_code: string
          phone_number: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["signup_request_status"]
          title: string
          updated_at: string
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          address: string
          admin_notes?: string | null
          assigned_company_id?: string | null
          assigned_role?: string | null
          city: string
          created_at?: string
          created_user_id?: string | null
          email: string
          full_name: string
          id?: string
          info_request_count?: number
          info_request_message?: string | null
          ip_hash?: string | null
          notes?: string | null
          organization?: string | null
          phone_country_code: string
          phone_number: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["signup_request_status"]
          title: string
          updated_at?: string
          user_agent?: string | null
        }
        Update: {
          address?: string
          admin_notes?: string | null
          assigned_company_id?: string | null
          assigned_role?: string | null
          city?: string
          created_at?: string
          created_user_id?: string | null
          email?: string
          full_name?: string
          id?: string
          info_request_count?: number
          info_request_message?: string | null
          ip_hash?: string | null
          notes?: string | null
          organization?: string | null
          phone_country_code?: string
          phone_number?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["signup_request_status"]
          title?: string
          updated_at?: string
          user_agent?: string | null
        }
        Relationships: []
      }
      stock_take_lines: {
        Row: {
          counted_qty: number | null
          created_at: string
          expected_qty: number
          id: string
          item_id: string
          reason: string | null
          stock_take_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          counted_qty?: number | null
          created_at?: string
          expected_qty?: number
          id?: string
          item_id: string
          reason?: string | null
          stock_take_id: string
          updated_at?: string
        }
        Update: {
          counted_qty?: number | null
          created_at?: string
          expected_qty?: number
          id?: string
          item_id?: string
          reason?: string | null
          stock_take_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_take_lines_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_take_lines_stock_take_id_fkey"
            columns: ["stock_take_id"]
            isOneToOne: false
            referencedRelation: "stock_takes"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_takes: {
        Row: {
          applied_at: string | null
          applied_by: string | null
          created_at: string
          created_by: string | null
          id: string
          label: string
          notes: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string | null
          applied_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          label: string
          notes?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          applied_at?: string | null
          applied_by?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string
          notes?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          reason?: string
        }
        Relationships: []
      }
      task_keys: {
        Row: {
          created_at: string
          name: string
          secret: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          name: string
          secret: string
        }
        Update: {
          created_at?: string
          name?: string
          secret?: string
        }
        Relationships: []
      }
      task_wakes: {
        Row: {
          last_at: string
          name: string
        }
        ComputedFields: never
        Insert: {
          last_at?: string
          name: string
        }
        Update: {
          last_at?: string
          name?: string
        }
        Relationships: []
      }
      tasks: {
        Row: {
          assigned_to: string | null
          created_at: string
          created_by: string
          description: string | null
          due_date: string | null
          id: string
          patient_id: string
          status: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          created_at?: string
          created_by: string
          description?: string | null
          due_date?: string | null
          id?: string
          patient_id: string
          status?: string | null
          title: string
        }
        Update: {
          assigned_to?: string | null
          created_at?: string
          created_by?: string
          description?: string | null
          due_date?: string | null
          id?: string
          patient_id?: string
          status?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      tool_assignments: {
        Row: {
          category_code: string | null
          created_at: string
          created_by: string | null
          id: string
          scope: string
          scope_id: string
          tool_code: string | null
        }
        ComputedFields: never
        Insert: {
          category_code?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          scope: string
          scope_id: string
          tool_code?: string | null
        }
        Update: {
          category_code?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          scope?: string
          scope_id?: string
          tool_code?: string | null
        }
        Relationships: []
      }
      tool_views: {
        Row: {
          last_viewed_at: string
          tool_id: string
          user_id: string
          view_count: number
        }
        ComputedFields: never
        Insert: {
          last_viewed_at?: string
          tool_id: string
          user_id: string
          view_count?: number
        }
        Update: {
          last_viewed_at?: string
          tool_id?: string
          user_id?: string
          view_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "tool_views_tool_id_fkey"
            columns: ["tool_id"]
            isOneToOne: false
            referencedRelation: "tools"
            referencedColumns: ["id"]
          },
        ]
      }
      tools: {
        Row: {
          allowed_roles: string[]
          allowed_user_ids: string[]
          category: string | null
          created_at: string
          created_by: string | null
          description: string | null
          entry_file: string | null
          icon: string | null
          id: string
          is_active: boolean
          is_deleted: boolean
          kind: string
          org_id: string | null
          slug: string
          storage_path: string
          title: string
          updated_at: string
          version: number
          visibility: string
        }
        ComputedFields: never
        Insert: {
          allowed_roles?: string[]
          allowed_user_ids?: string[]
          category?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          entry_file?: string | null
          icon?: string | null
          id?: string
          is_active?: boolean
          is_deleted?: boolean
          kind: string
          org_id?: string | null
          slug: string
          storage_path: string
          title: string
          updated_at?: string
          version?: number
          visibility?: string
        }
        Update: {
          allowed_roles?: string[]
          allowed_user_ids?: string[]
          category?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          entry_file?: string | null
          icon?: string | null
          id?: string
          is_active?: boolean
          is_deleted?: boolean
          kind?: string
          org_id?: string | null
          slug?: string
          storage_path?: string
          title?: string
          updated_at?: string
          version?: number
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "tools_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organisations"
            referencedColumns: ["id"]
          },
        ]
      }
      treatment_plan_options: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          finalized_at: string | null
          finalized_by: string | null
          finding_ids: Json | null
          id: string
          is_deleted: boolean | null
          option_name: string
          patient_id: string
          procedures: Json | null
          status: string | null
          total_estimate: number | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          finalized_at?: string | null
          finalized_by?: string | null
          finding_ids?: Json | null
          id?: string
          is_deleted?: boolean | null
          option_name: string
          patient_id: string
          procedures?: Json | null
          status?: string | null
          total_estimate?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          finalized_at?: string | null
          finalized_by?: string | null
          finding_ids?: Json | null
          id?: string
          is_deleted?: boolean | null
          option_name?: string
          patient_id?: string
          procedures?: Json | null
          status?: string | null
          total_estimate?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "treatment_plan_options_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      treatment_plans: {
        Row: {
          case_request_id: string | null
          created_at: string
          guest_remark_cap: number | null
          guest_remarks_enabled: boolean
          id: string
          is_deleted: boolean | null
          is_finalized: boolean | null
          locked_at: string | null
          locked_by: string | null
          notes: string | null
          parent_plan_id: string | null
          phase_id: string
          plan_date: string | null
          plan_name: string
          plan_preset_id: string | null
          revision_number: number
          root_plan_id: string | null
          share_token: string | null
          share_token_expires_at: string | null
          share_token_pin_hash: string | null
          share_token_pin_set_at: string | null
          share_token_revoked_at: string | null
          sort_order: number
          status: string | null
          superseded_by: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          case_request_id?: string | null
          created_at?: string
          guest_remark_cap?: number | null
          guest_remarks_enabled?: boolean
          id?: string
          is_deleted?: boolean | null
          is_finalized?: boolean | null
          locked_at?: string | null
          locked_by?: string | null
          notes?: string | null
          parent_plan_id?: string | null
          phase_id: string
          plan_date?: string | null
          plan_name: string
          plan_preset_id?: string | null
          revision_number?: number
          root_plan_id?: string | null
          share_token?: string | null
          share_token_expires_at?: string | null
          share_token_pin_hash?: string | null
          share_token_pin_set_at?: string | null
          share_token_revoked_at?: string | null
          sort_order?: number
          status?: string | null
          superseded_by?: string | null
          updated_at?: string
        }
        Update: {
          case_request_id?: string | null
          created_at?: string
          guest_remark_cap?: number | null
          guest_remarks_enabled?: boolean
          id?: string
          is_deleted?: boolean | null
          is_finalized?: boolean | null
          locked_at?: string | null
          locked_by?: string | null
          notes?: string | null
          parent_plan_id?: string | null
          phase_id?: string
          plan_date?: string | null
          plan_name?: string
          plan_preset_id?: string | null
          revision_number?: number
          root_plan_id?: string | null
          share_token?: string | null
          share_token_expires_at?: string | null
          share_token_pin_hash?: string | null
          share_token_pin_set_at?: string | null
          share_token_revoked_at?: string | null
          sort_order?: number
          status?: string | null
          superseded_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "treatment_plans_parent_plan_id_fkey"
            columns: ["parent_plan_id"]
            isOneToOne: false
            referencedRelation: "treatment_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "treatment_plans_phase_id_fkey"
            columns: ["phase_id"]
            isOneToOne: false
            referencedRelation: "phases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "treatment_plans_superseded_by_fkey"
            columns: ["superseded_by"]
            isOneToOne: false
            referencedRelation: "treatment_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      user_archives: {
        Row: {
          archived_at: string
          archived_by: string | null
          archived_by_name: string | null
          display_name: string | null
          email: string | null
          id: string
          restored_at: string | null
          restored_by: string | null
          role: string | null
          snapshot: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string
          archived_by?: string | null
          archived_by_name?: string | null
          display_name?: string | null
          email?: string | null
          id?: string
          restored_at?: string | null
          restored_by?: string | null
          role?: string | null
          snapshot: NonNullable<Json>
          user_id: string
        }
        Update: {
          archived_at?: string
          archived_by?: string | null
          archived_by_name?: string | null
          display_name?: string | null
          email?: string | null
          id?: string
          restored_at?: string | null
          restored_by?: string | null
          role?: string | null
          snapshot?: NonNullable<Json>
          user_id?: string
        }
        Relationships: []
      }
      user_assignments: {
        Row: {
          assigned_by: string | null
          assignment_entity_id: string | null
          assignment_type: string
          assignment_value: string
          created_at: string
          expires_at: string | null
          id: string
          is_primary: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_by?: string | null
          assignment_entity_id?: string | null
          assignment_type: string
          assignment_value: string
          created_at?: string
          expires_at?: string | null
          id?: string
          is_primary?: boolean
          user_id: string
        }
        Update: {
          assigned_by?: string | null
          assignment_entity_id?: string | null
          assignment_type?: string
          assignment_value?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          is_primary?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_assignments_assignment_entity_id_fkey"
            columns: ["assignment_entity_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
        ]
      }
      user_custom_roles: {
        Row: {
          assigned_by: string | null
          created_at: string
          role_key: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_by?: string | null
          created_at?: string
          role_key: string
          user_id: string
        }
        Update: {
          assigned_by?: string | null
          created_at?: string
          role_key?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_custom_roles_role_key_fkey"
            columns: ["role_key"]
            isOneToOne: false
            referencedRelation: "custom_roles"
            referencedColumns: ["key"]
          },
        ]
      }
      user_permission_overrides: {
        Row: {
          created_at: string
          created_by: string | null
          granted: boolean
          id: string
          permission_id: string
          resource: string | null
          scope: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          granted: boolean
          id?: string
          permission_id: string
          resource?: string | null
          scope?: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          granted?: boolean
          id?: string
          permission_id?: string
          resource?: string | null
          scope?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_permission_overrides_permission_id_fkey"
            columns: ["permission_id"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role?: string
          user_id: string
        }
        Update: {
          id?: string
          role?: string
          user_id?: string
        }
        Relationships: []
      }
      vendor_orders: {
        Row: {
          ack_received_at: string | null
          carrier: string | null
          client_visible: boolean
          cost_amount: number
          cost_base_currency: string
          cost_currency: string
          cost_fx_rate: number | null
          created_at: string
          created_by: string | null
          expected_arrival_date: string | null
          expense_id: string | null
          id: string
          invoice_id: string | null
          is_billable: boolean
          lot_id: string
          lot_kind: string
          manual_status_notes: string | null
          patient_id: string
          production_job_id: string | null
          received_at: string | null
          received_by: string | null
          sent_email_communication_id: string | null
          status: string
          tracking_number: string | null
          tracking_url: string | null
          updated_at: string
          vendor_email: string | null
          vendor_entity_id: string | null
          vendor_name: string
        }
        ComputedFields: never
        Insert: {
          ack_received_at?: string | null
          carrier?: string | null
          client_visible?: boolean
          cost_amount?: number
          cost_base_currency?: string
          cost_currency?: string
          cost_fx_rate?: number | null
          created_at?: string
          created_by?: string | null
          expected_arrival_date?: string | null
          expense_id?: string | null
          id?: string
          invoice_id?: string | null
          is_billable?: boolean
          lot_id: string
          lot_kind: string
          manual_status_notes?: string | null
          patient_id: string
          production_job_id?: string | null
          received_at?: string | null
          received_by?: string | null
          sent_email_communication_id?: string | null
          status?: string
          tracking_number?: string | null
          tracking_url?: string | null
          updated_at?: string
          vendor_email?: string | null
          vendor_entity_id?: string | null
          vendor_name: string
        }
        Update: {
          ack_received_at?: string | null
          carrier?: string | null
          client_visible?: boolean
          cost_amount?: number
          cost_base_currency?: string
          cost_currency?: string
          cost_fx_rate?: number | null
          created_at?: string
          created_by?: string | null
          expected_arrival_date?: string | null
          expense_id?: string | null
          id?: string
          invoice_id?: string | null
          is_billable?: boolean
          lot_id?: string
          lot_kind?: string
          manual_status_notes?: string | null
          patient_id?: string
          production_job_id?: string | null
          received_at?: string | null
          received_by?: string | null
          sent_email_communication_id?: string | null
          status?: string
          tracking_number?: string | null
          tracking_url?: string | null
          updated_at?: string
          vendor_email?: string | null
          vendor_entity_id?: string | null
          vendor_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_orders_expense_id_fkey"
            columns: ["expense_id"]
            isOneToOne: false
            referencedRelation: "expenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_orders_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_orders_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_orders_production_job_id_fkey"
            columns: ["production_job_id"]
            isOneToOne: false
            referencedRelation: "production_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_orders_vendor_entity_id_fkey"
            columns: ["vendor_entity_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
        ]
      }
      visits: {
        Row: {
          created_at: string
          created_by: string | null
          forwarded_invoice_id: string | null
          id: string
          is_deleted: boolean
          note: string | null
          patient_id: string
          plan_id: string | null
          provider_id: string | null
          purpose_icd10: NonNullable<Json>
          status: string
          updated_at: string
          visit_date: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          forwarded_invoice_id?: string | null
          id?: string
          is_deleted?: boolean
          note?: string | null
          patient_id: string
          plan_id?: string | null
          provider_id?: string | null
          purpose_icd10?: NonNullable<Json>
          status?: string
          updated_at?: string
          visit_date?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          forwarded_invoice_id?: string | null
          id?: string
          is_deleted?: boolean
          note?: string | null
          patient_id?: string
          plan_id?: string | null
          provider_id?: string | null
          purpose_icd10?: NonNullable<Json>
          status?: string
          updated_at?: string
          visit_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "visits_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      visual_guides: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          image_path: string
          is_deleted: boolean
          module_tag: string
          name: string
          sort_order: number
          updated_at: string
          visible_roles: string[]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          image_path: string
          is_deleted?: boolean
          module_tag?: string
          name: string
          sort_order?: number
          updated_at?: string
          visible_roles?: string[]
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          image_path?: string
          is_deleted?: boolean
          module_tag?: string
          name?: string
          sort_order?: number
          updated_at?: string
          visible_roles?: string[]
        }
        Relationships: []
      }
    }
    Views: {
      profiles_directory_admin: {
        Row: {
          display_name: string | null
          email: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          display_name?: string | null
          email?: string | null
          user_id?: string | null
        }
        Update: {
          display_name?: string | null
          email?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      profiles_public: {
        Row: {
          display_name: string | null
          thumbnail_url: string | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_all_lots: {
        Row: {
          acknowledged_at: string | null
          approval_required: boolean | null
          approved_at: string | null
          arch: string | null
          created_at: string | null
          delivered_at: string | null
          device_subtype: string | null
          device_type: string | null
          eta_delivery_date: string | null
          eta_ship_date: string | null
          handed_over_at: string | null
          id: string | null
          kind: string | null
          notes: string | null
          patient_id: string | null
          production_job_id: string | null
          quantity: number | null
          shipment_id: string | null
          shipped_at: string | null
          status: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_card_history: {
        Row: {
          entity_id: string | null
          entity_kind: string | null
          hops: Json | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_lot_financials: {
        Row: {
          device_type: string | null
          invoice_revenue_total: number | null
          lot_id: string | null
          lot_kind: string | null
          lot_status: string | null
          margin: number | null
          patient_id: string | null
          shipping_cost_total: number | null
          vendor_cost_total: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "device_lots_patient_id_fkey"
            columns: ["patient_id"]
            isOneToOne: false
            referencedRelation: "patients"
            referencedColumns: ["id"]
          },
        ]
      }
      v_vendor_performance: {
        Row: {
          acknowledged_orders: number | null
          avg_ack_hours: number | null
          cancelled_orders: number | null
          last_order_at: string | null
          on_time_pct: number | null
          received_orders: number | null
          total_orders: number | null
          total_spend: number | null
          vendor_entity_id: string | null
          vendor_name: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "vendor_orders_vendor_entity_id_fkey"
            columns: ["vendor_entity_id"]
            isOneToOne: false
            referencedRelation: "settings_entities"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      _portal_care_team: { Args: { _patient_id: string }; Returns: string[] }
      _slugify: { Args: { txt: string }; Returns: string }
      access_edges: {
        Args: { _patient?: string; _user?: string }
        Returns: {
          patient_id: string
          route: string
          user_id: string
        }[]
      }
      access_edges_selftest: {
        Args: Record<PropertyKey, never>
        Returns: {
          check_name: string
          detail: string
          passed: boolean
        }[]
      }
      access_integrity_register: {
        Args: Record<PropertyKey, never>
        Returns: {
          detail: string
          kind: string
          subject: string
          subject_id: string
        }[]
      }
      access_parity_probe: {
        Args: Record<PropertyKey, never>
        Returns: {
          action: string
          granted: boolean
          kind: string
          module: string
          patient_id: string
          resource: string
          user_id: string
        }[]
      }
      access_parity_take: {
        Args: { _label: string }
        Returns: {
          checksum: string
          granted: number
          kind: string
          rows: number
        }[]
      }
      access_snapshot: {
        Args: Record<PropertyKey, never>
        Returns: {
          granted: boolean
          patient_id: string
          patient_label: string
          reason: string
          role: string
          user_id: string
          user_label: string
        }[]
      }
      acknowledge_lot_receipt: {
        Args: { _lot_id: string; _notes?: string }
        Returns: undefined
      }
      adjust_aligner_due_date: {
        Args: {
          _aligner_number: number
          _new_due_date: string
          _reason?: string
          _treatment_id: string
        }
        Returns: undefined
      }
      adjust_aligner_schedule: {
        Args: {
          _new_days: number
          _new_total: number
          _reason?: string
          _treatment_id: string
        }
        Returns: undefined
      }
      admin_backfill_preset_codes: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_dedupe_presets: { Args: { dry_run?: boolean }; Returns: Json }
      admin_handbook_snapshot: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      analytics_summary: { Args: { _range_days?: number }; Returns: Json }
      apply_stock_take: { Args: { _take_id: string }; Returns: Json }
      approve_device_lot_production: {
        Args: {
          _lot_id: string
          _vendor_email?: string
          _vendor_entity_id?: string
          _vendor_message?: string
          _vendor_name?: string
        }
        Returns: string
      }
      approve_lot_production: {
        Args: {
          _lot_id: string
          _vendor_email?: string
          _vendor_message?: string
          _vendor_name?: string
        }
        Returns: string
      }
      approve_shop_item_request:
        | {
            Args: {
              _admin_notes: string
              _base_price: number
              _category_id: string
              _description: string
              _freight: number
              _id: string
              _images: string[]
              _kind: string
              _name: string
              _new_category_name: string
            }
            Returns: string
          }
        | {
            Args: {
              _admin_notes: string
              _base_price: number
              _category_id: string
              _description: string
              _freight: number
              _id: string
              _images: string[]
              _inventory_item_id: string
              _kind: string
              _name: string
              _new_category_name: string
              _visible_org_ids: string[]
            }
            Returns: string
          }
      assignment_grant_preview: {
        Args: {
          _entity_id: string
          _type: string
          _user: string
          _value: string
        }
        Returns: number
      }
      backup_manifest: { Args: { _tables?: string[] }; Returns: Json }
      bill_procedures: {
        Args: { _patient_id: string; _procedure_ids?: string[] }
        Returns: Json
      }
      bill_procedures_selftest: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      bulk_update_device_lot_status: {
        Args: { p_lot_ids: string[]; p_reason?: string; p_status: string }
        Returns: number
      }
      can_access_entity: {
        Args: { _id: string; _kind: string; _user_id: string }
        Returns: boolean
      }
      can_access_job: {
        Args: { _job_id: string; _user_id: string }
        Returns: boolean
      }
      can_access_patient: {
        Args: { _patient_id: string; _user_id: string }
        Returns: boolean
      }
      can_access_plan: {
        Args: { _phase_id: string; _user_id: string }
        Returns: boolean
      }
      can_access_plan_by_id: {
        Args: { _plan_id: string; _user_id: string }
        Returns: boolean
      }
      can_access_storage_path: {
        Args: { _path: string; _user_id: string }
        Returns: boolean
      }
      can_admin_internal_ai: { Args: { _user: string }; Returns: boolean }
      can_approve_purchase: { Args: { _user: string }; Returns: boolean }
      can_approve_purchase_for: {
        Args: { _org: string; _user: string }
        Returns: boolean
      }
      can_asset_action: {
        Args: { _action: string; _is_owner: boolean; _user_id: string }
        Returns: boolean
      }
      can_author_plans: { Args: { _user: string }; Returns: boolean }
      can_invite_to_org: {
        Args: { _org: string; _user: string }
        Returns: boolean
      }
      can_manage_catalogue: { Args: { _user: string }; Returns: boolean }
      can_manage_knowledge: {
        Args: { _org?: string; _user: string }
        Returns: boolean
      }
      can_manage_org_prices: {
        Args: { _org: string; _user: string }
        Returns: boolean
      }
      can_manage_stock_takes: { Args: { _user: string }; Returns: boolean }
      can_progress_plans: { Args: { _user: string }; Returns: boolean }
      can_read_entity: {
        Args: { _entity: string; _user: string }
        Returns: boolean
      }
      can_read_profile: {
        Args: { _target: string; _viewer: string }
        Returns: boolean
      }
      can_use_inventory: {
        Args: { _action: string; _org: string; _user: string }
        Returns: boolean
      }
      can_use_tool: {
        Args: { _tool_slug: string; _user_id: string }
        Returns: boolean
      }
      cancel_vendor_order: {
        Args: { p_reason?: string; p_vendor_order_id: string }
        Returns: Json
      }
      check_ai_usage_cap: { Args: { _user_id: string }; Returns: Json }
      check_edge_rate_limit: {
        Args: {
          _bucket: string
          _limit?: number
          _user_id: string
          _window_seconds?: number
        }
        Returns: Json
      }
      check_intent_rate_limit: {
        Args: { _limit?: number; _user_id: string }
        Returns: Json
      }
      check_quick_capture_rate: {
        Args: { _limit?: number; _user_id: string }
        Returns: boolean
      }
      circle_delete_preview: { Args: { _circle: string }; Returns: Json }
      circle_has_member: {
        Args: { _circle: string; _user: string }
        Returns: boolean
      }
      circle_integrity_report: {
        Args: Record<PropertyKey, never>
        Returns: {
          circle_id: string
          circle_name: string
          kind: string
          org_id: string
          ref_id: string
          ref_type: string
          row_id: string
        }[]
      }
      circle_member_grant_preview: {
        Args: { _circle: string; _member_id: string; _member_type: string }
        Returns: {
          people: number
          projects: number
        }[]
      }
      circle_test_cleanup: { Args: { _circle: string }; Returns: undefined }
      circle_test_manager_link: {
        Args: { _create: boolean; _org: string; _user: string }
        Returns: string
      }
      circle_turn1_selftest: {
        Args: Record<PropertyKey, never>
        Returns: {
          check_name: string
          detail: string
          passed: boolean
        }[]
      }
      circle_turn5_checks: {
        Args: Record<PropertyKey, never>
        Returns: {
          check_name: string
          detail: string
          passed: boolean
        }[]
      }
      claim_pending_events: {
        Args: { _limit?: number }
        Returns: {
          actor_id: string | null
          actor_type: string
          aggregate_id: string
          aggregate_type: string
          attempts: number
          caused_by_event_id: string | null
          depth: number
          event_type: string
          id: string
          last_error: string | null
          next_attempt_at: string | null
          occurred_at: string
          patient_id: string | null
          payload: NonNullable<Json>
          processed_at: string | null
          status: string
        }[]
        SetofOptions: {
          from: "*"
          to: "domain_events"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      classify_rejected_entity_id: {
        Args: { _clinic?: string; _id: string; _kind: string }
        Returns: string
      }
      communication_belongs_to_org: {
        Args: { _message: string; _org: string }
        Returns: boolean
      }
      companion_access: {
        Args: { _pin?: string; _token: string }
        Returns: Json
      }
      companion_booking_access: {
        Args: { _parent_hash: string; _patient_id: string; _pin?: string }
        Returns: Json
      }
      convert_case_advisory_lock: {
        Args: { _case_id: string }
        Returns: undefined
      }
      copy_org_prices: { Args: { _from: string; _to: string }; Returns: Json }
      create_organisation: {
        Args: {
          _kind: string
          _name: string
          _owner_user_id?: string
          _slug?: string
        }
        Returns: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          billing_address: string | null
          created_at: string
          credit_expiry_months: number
          default_currency: string | null
          id: string
          invoice_footer: string | null
          invoice_prefix: string | null
          is_default: boolean
          is_internal: boolean
          kind: string
          legal_name: string | null
          name: string
          slug: string | null
          tax_identifier: string | null
          thumbnail_url: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "organisations"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_organisation_guided: {
        Args: {
          _billing_address?: string
          _default_currency?: string
          _invoice_prefix?: string
          _kind: string
          _legal_name?: string
          _modules: string[]
          _name: string
          _owner_user_id?: string
          _tax_identifier?: string
        }
        Returns: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          billing_address: string | null
          created_at: string
          credit_expiry_months: number
          default_currency: string | null
          id: string
          invoice_footer: string | null
          invoice_prefix: string | null
          is_default: boolean
          is_internal: boolean
          kind: string
          legal_name: string | null
          name: string
          slug: string | null
          tax_identifier: string | null
          thumbnail_url: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "organisations"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_plan_refinement: { Args: { _plan_id: string }; Returns: string }
      create_public_booking: {
        Args: {
          _contact_email: string
          _contact_phone: string
          _notes?: string
          _patient_name: string
          _pin?: string
          _start_at: string
          _token: string
        }
        Returns: Json
      }
      credit_lot_expiry_months: { Args: { _org?: string }; Returns: number }
      credit_lot_selftest: {
        Args: Record<PropertyKey, never>
        Returns: {
          check_name: string
          detail: string
          passed: boolean
        }[]
      }
      credit_note_selftest: { Args: Record<PropertyKey, never>; Returns: Json }
      dashboard_counts: { Args: Record<PropertyKey, never>; Returns: Json }
      decide_treatment_plan: {
        Args: { _decision: string; _plan_id: string }
        Returns: string
      }
      decrement_inventory_stock: {
        Args: { _item_id: string; _qty: number }
        Returns: number
      }
      deliver_shipment: {
        Args: { _delivery_date?: string; _shipment_id: string }
        Returns: Json
      }
      dispatch_charge_selftest: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      effective_module_access: {
        Args: { _user: string }
        Returns: {
          can_approve: boolean
          can_create: boolean
          can_delete: boolean
          can_edit: boolean
          can_manage: boolean
          can_view: boolean
          module: string
          org_enabled: boolean
          resource_rows: number
        }[]
      }
      effective_project_count: { Args: { _user: string }; Returns: number }
      emit_capacity_overload: {
        Args: { p_threshold?: number }
        Returns: number
      }
      emit_event: {
        Args: {
          _aggregate_id: string
          _aggregate_type: string
          _caused_by?: string
          _event_type: string
          _patient_id?: string
          _payload?: Json
        }
        Returns: string
      }
      emit_overdue_invoices: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      ensure_auto_task: {
        Args: {
          _created_by: string
          _description: string
          _patient_id: string
          _title: string
        }
        Returns: undefined
      }
      ensure_entity_circle: { Args: { p_entity_id: string }; Returns: string }
      entity_access_coverage: {
        Args: Record<PropertyKey, never>
        Returns: {
          entity_id: string
          entity_name: string
          entity_type: string
          people: number
          projects: number
          routes: string
        }[]
      }
      entity_circle_authorised: { Args: { _entity: string }; Returns: boolean }
      entity_circle_backfill: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      entity_circle_backfill_preview: {
        Args: Record<PropertyKey, never>
        Returns: {
          entity_name: string
          entity_type: string
          note: string
          section: string
          subject: string
        }[]
      }
      entity_delete_preview: { Args: { _entity: string }; Returns: Json }
      estimate_from_plan_option: {
        Args: { _mode?: string; _option_id: string; _plan_id?: string }
        Returns: Json
      }
      finalize_consent_signature: { Args: { _payload: Json }; Returns: Json }
      get_asset_access_policy: {
        Args: { _user_id: string }
        Returns: {
          download_others: boolean
          download_own: boolean
          force_watermark_on_download: boolean
          view_others: boolean
          view_own: boolean
        }[]
      }
      get_available_slots: {
        Args: {
          _date: string
          _provider_id: string
          _slot_duration_minutes?: number
        }
        Returns: {
          is_available: boolean
          slot_end: string
          slot_start: string
        }[]
      }
      get_effective_tz: { Args: { _patient_id: string }; Returns: string }
      get_my_inbox: {
        Args: { _limit?: number }
        Returns: {
          created_at: string
          detail: string
          due_at: string
          link: string
          mine_as: string
          patient_id: string
          ref_id: string
          severity: string
          source: string
          title: string
        }[]
      }
      get_patient_portal: {
        Args: { _pin?: string; _token: string }
        Returns: Json
      }
      get_patient_portal_extras: {
        Args: { _pin?: string; _token: string }
        Returns: Json
      }
      get_public_booking_slots: {
        Args: { _pin?: string; _token: string }
        Returns: Json
      }
      handover_lot: {
        Args: { _lot_id: string; _notes?: string }
        Returns: undefined
      }
      has_permission:
        | {
            Args: { _action: string; _module: string; _user: string }
            Returns: boolean
          }
        | {
            Args: {
              _action: string
              _module: string
              _resource: string
              _user: string
            }
            Returns: boolean
          }
        | {
            Args: {
              _action: string
              _module: string
              _org: string
              _resource: string
              _user: string
            }
            Returns: boolean
          }
      has_role: { Args: { _role: string; _user_id: string }; Returns: boolean }
      hash_portal_pin: {
        Args: { _patient_id: string; _pin: string }
        Returns: string
      }
      hub_search: { Args: { _limit?: number; _q: string }; Returns: Json }
      identity_health: { Args: Record<PropertyKey, never>; Returns: Json }
      identity_match_candidates: {
        Args: { _kind: string; _raw: string }
        Returns: {
          city: string
          entity_id: string
          entity_name: string
          entity_type: string
        }[]
      }
      identity_name_fallback_enabled: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      identity_resolve_review: {
        Args: { _entity_id: string; _queue_id: string }
        Returns: undefined
      }
      identity_writes_selftest: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      impersonation_end: {
        Args: { _reason?: string; _session_id?: string }
        Returns: Json
      }
      impersonation_start: {
        Args: { _allow_writes?: boolean; _target_user_id: string }
        Returns: Json
      }
      invoice_draft_leave_selftest: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      invoice_overpayment_report: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount: number
          credits: number
          invoice_id: string
          invoice_number: string
          last_receipt_at: string
          overpaid: number
          patient_id: string
          receipts: number
          status: string
        }[]
      }
      invoice_reconciliation_report: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount: number
          balance_due: number
          credits: number
          drift: number
          invoice_id: string
          invoice_number: string
          overpaid: number
          receipts: number
          status: string
        }[]
      }
      invoice_transition_selftest: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      is_client_org_member: { Args: { _user: string }; Returns: boolean }
      is_org_primary: { Args: { _org: string }; Returns: boolean }
      is_platform_only_permission: {
        Args: { _action: string; _module: string }
        Returns: boolean
      }
      is_share_token_valid: {
        Args: { _expires_at: string; _revoked_at: string }
        Returns: boolean
      }
      issue_capture_token: { Args: { _patient_id: string }; Returns: string }
      issue_credit_note: {
        Args: {
          _amount: number
          _invoice_id: string
          _items?: Json
          _reason?: string
        }
        Returns: Json
      }
      kb_doc_is_live: {
        Args: {
          _doc: Omit<
            Database["public"]["Tables"]["kb_documents"]["Row"],
            Database["public"]["Tables"]["kb_documents"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      ledger_can_manage: { Args: { _org: string }; Returns: boolean }
      ledger_can_read: { Args: Record<PropertyKey, never>; Returns: boolean }
      ledger_can_see: {
        Args: { _org: string; _party: string }
        Returns: boolean
      }
      ledger_can_write: { Args: Record<PropertyKey, never>; Returns: boolean }
      ledger_is_internal: { Args: Record<PropertyKey, never>; Returns: boolean }
      link_vendor_order_to_invoice: {
        Args: {
          p_invoice_id: string
          p_unit_price?: number
          p_vendor_order_id: string
        }
        Returns: Json
      }
      list_message_recipients: {
        Args: Record<PropertyKey, never>
        Returns: {
          display_name: string
          is_admin: boolean
          user_id: string
        }[]
      }
      lock_backfill_selftest: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      log_impersonated_action: {
        Args: {
          _action: string
          _details?: string
          _is_write?: boolean
          _session_id: string
          _target_id: string
          _target_name?: string
          _target_type: string
        }
        Returns: string
      }
      log_state_change: {
        Args: {
          _action: string
          _entity_id: string
          _entity_type: string
          _link?: string
          _new_value?: string
          _old_value?: string
          _patient_id: string
          _reason: string
          _recipients?: string[]
        }
        Returns: undefined
      }
      manage_message_inbox: {
        Args: { _action: string; _ids: string[]; _org: string; _tag?: string }
        Returns: number
      }
      mark_vendor_received: {
        Args: { _notes?: string; _vendor_order_id: string }
        Returns: undefined
      }
      message_inbox_list: {
        Args: { _ids: string[]; _org: string }
        Returns: {
          archived_at: string
          communication_id: string
          tag: string
        }[]
      }
      message_inbox_orgs: {
        Args: Record<PropertyKey, never>
        Returns: {
          can_manage: boolean
          id: string
          name: string
        }[]
      }
      message_platform_admins: {
        Args: { _body: string; _subject: string }
        Returns: number
      }
      my_entity_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      my_org_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      my_org_roles: {
        Args: Record<PropertyKey, never>
        Returns: {
          org_id: string
          org_name: string
          role: string
        }[]
      }
      my_practice_doctors: {
        Args: Record<PropertyKey, never>
        Returns: {
          clinic_name: string
          doctor_name: string
        }[]
      }
      next_document_number: {
        Args: { _prefix: string; _year?: number }
        Returns: string
      }
      norm_entity_name: { Args: { _txt: string }; Returns: string }
      notification_canonical_event: {
        Args: { _event_type: string }
        Returns: string
      }
      notification_key_reconciliation: {
        Args: Record<PropertyKey, never>
        Returns: {
          active_rule_count: number
          canonical: string
          emitted_count: number
          event_type: string
          has_template: boolean
          rule_count: number
          template_enabled: boolean
          verdict: string
        }[]
      }
      notification_template_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          active_rules: number
          bus_events: number
          event_type: string
          last_bus_event: string
        }[]
      }
      org_assignment_overview: {
        Args: { _org: string }
        Returns: {
          assignment_entity_id: string
          assignment_id: string
          assignment_type: string
          assignment_value: string
          display_name: string
          email: string
          entity_name: string
          entity_org_id: string
          expires_at: string
          projects_granted: number
          resolves_to_entity: boolean
          user_id: string
        }[]
      }
      org_default_modules: {
        Args: { _kind: string }
        Returns: {
          enabled: boolean
          module: string
        }[]
      }
      org_has_non_project_access: { Args: { _org: string }; Returns: boolean }
      org_lead_of: { Args: { _org: string; _user: string }; Returns: boolean }
      org_module_enabled: {
        Args: { _module: string; _org: string; _user?: string }
        Returns: boolean
      }
      org_module_live_count: {
        Args: { _module: string; _org: string }
        Returns: number
      }
      org_module_off_preview: {
        Args: { _module: string; _org: string }
        Returns: {
          display_name: string
          keeps_access: boolean
          user_id: string
        }[]
      }
      org_people_overview: {
        Args: { _org: string }
        Returns: {
          display_name: string
          email: string
          global_role: string
          is_primary: boolean
          linked_entity_name: string
          linked_via: string
          org_role: string
          projects_visible: number
          user_id: string
        }[]
      }
      org_project_ids: {
        Args: { _org: string }
        Returns: {
          id: string
        }[]
      }
      org_remove_member: {
        Args: { _org: string; _reason?: string; _user: string }
        Returns: Json
      }
      org_revoke_assignment: {
        Args: { _assignment: string; _reason?: string }
        Returns: Json
      }
      org_role_cap: { Args: { _global_role: string }; Returns: string }
      org_role_of: { Args: { _org: string; _user: string }; Returns: string }
      org_role_rank: { Args: { _role: string }; Returns: number }
      organisation_delete_preview: { Args: { _org: string }; Returns: Json }
      patient_portal_summary: { Args: { _user_id?: string }; Returns: Json }
      patient_sign_own_consent: { Args: { _payload: Json }; Returns: Json }
      plan_aligner_lots: {
        Args: { _batch_size?: number; _treatment_id: string }
        Returns: number
      }
      plan_estimate_selftest: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      plan_lock_selftest: { Args: Record<PropertyKey, never>; Returns: Json }
      practice_analytics: {
        Args: { _org: string; _range_days?: number }
        Returns: Json
      }
      practice_tz: { Args: Record<PropertyKey, never>; Returns: string }
      project_org_id: { Args: { _patient: string }; Returns: string }
      provision_approve_invite: {
        Args: { _invite: string }
        Returns: {
          approved_by: string | null
          assignment_entity_id: string | null
          assignment_type: string | null
          assignment_value: string | null
          auth_user_id: string | null
          completed_at: string | null
          created_at: string
          display_name: string | null
          email: string
          global_role: string
          id: string
          intentional_no_access: boolean
          invited_by: string | null
          last_error: string | null
          no_access_reason: string | null
          org_id: string
          org_role: string
          status: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "member_invites"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      provision_attach_auth_user: {
        Args: { _auth_user: string; _invite: string }
        Returns: undefined
      }
      provision_cancel_invite: { Args: { _invite: string }; Returns: undefined }
      provision_commit: {
        Args: { _auth_user: string; _invite: string }
        Returns: Json
      }
      provision_invite: {
        Args: {
          _assignment_entity_id?: string
          _assignment_type?: string
          _assignment_value?: string
          _display_name?: string
          _email: string
          _global_role?: string
          _org: string
          _org_role?: string
        }
        Returns: {
          approved_by: string | null
          assignment_entity_id: string | null
          assignment_type: string | null
          assignment_value: string | null
          auth_user_id: string | null
          completed_at: string | null
          created_at: string
          display_name: string | null
          email: string
          global_role: string
          id: string
          intentional_no_access: boolean
          invited_by: string | null
          last_error: string | null
          no_access_reason: string | null
          org_id: string
          org_role: string
          status: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "member_invites"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      provision_park_no_access: {
        Args: {
          _assignment_entity_id?: string
          _assignment_type?: string
          _assignment_value?: string
          _display_name?: string
          _email: string
          _global_role?: string
          _org: string
          _org_role?: string
          _reason?: string
        }
        Returns: {
          approved_by: string | null
          assignment_entity_id: string | null
          assignment_type: string | null
          assignment_value: string | null
          auth_user_id: string | null
          completed_at: string | null
          created_at: string
          display_name: string | null
          email: string
          global_role: string
          id: string
          intentional_no_access: boolean
          invited_by: string | null
          last_error: string | null
          no_access_reason: string | null
          org_id: string
          org_role: string
          status: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "member_invites"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      provision_preview_access: {
        Args: {
          _assignment_entity_id: string
          _assignment_type: string
          _assignment_value: string
          _global_role: string
        }
        Returns: number
      }
      provision_reconcile_overview: {
        Args: { _org: string; _stale_minutes?: number }
        Returns: Json
      }
      provision_record_error: {
        Args: { _error: string; _invite: string }
        Returns: undefined
      }
      prune_ai_cache: { Args: Record<PropertyKey, never>; Returns: number }
      purchase_request_approvers: {
        Args: { _request: string }
        Returns: string[]
      }
      purge_expired_voice_notes: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      purge_old_ai_cache: { Args: Record<PropertyKey, never>; Returns: number }
      queue_identity_review: {
        Args: {
          _field: string
          _id: string
          _kind: string
          _label: string
          _raw: string
          _table: string
        }
        Returns: undefined
      }
      queue_rejected_entity_id: {
        Args: {
          _clinic?: string
          _id: string
          _kind: string
          _label: string
          _supplied: string
          _table: string
        }
        Returns: undefined
      }
      reachable_admin_count: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      realtime_can_read_topic: { Args: { _topic: string }; Returns: boolean }
      receipt_duplicate_selftest: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      receipt_posting_selftest: { Args: { _atomic?: boolean }; Returns: Json }
      receive_purchase_request: {
        Args: { _notes?: string; _request_id: string }
        Returns: Json
      }
      receive_shop_order: {
        Args: { _estimate: string; _org: string }
        Returns: number
      }
      record_ai_usage: {
        Args: {
          _cost_cents?: number
          _function_name: string
          _input_tokens: number
          _model: string
          _output_tokens: number
          _user_id: string
        }
        Returns: Json
      }
      record_invoice_receipt: {
        Args: {
          _amount: number
          _idempotency_key?: string
          _invoice_id: string
          _notes?: string
          _payment_date: string
          _payment_method?: string
          _reference_number?: string
        }
        Returns: Json
      }
      remove_user_assignment: {
        Args: { _assignment_id: string; _reason?: string }
        Returns: Json
      }
      request_production_from_report: {
        Args: {
          _device_type?: string
          _notes?: string
          _patient_id: string
          _plan_id?: string
        }
        Returns: string
      }
      reschedule_aligner_series: {
        Args: {
          _confirmed_aligner: number
          _confirmed_on: string
          _treatment_id: string
        }
        Returns: undefined
      }
      resolve_caller_entity_id: {
        Args: { _clinic?: string; _kind: string; _raw: string }
        Returns: string
      }
      resolve_capture_token: { Args: { _token: string }; Returns: string }
      resolve_contribution_rate: {
        Args: { _claim_type: string; _on: string; _org: string; _party: string }
        Returns: {
          amount: number
          basis: string
          line_id: string
          percent: number
          schedule_id: string
        }[]
      }
      resolve_entity_id: {
        Args: { _kind: string; _raw: string }
        Returns: string
      }
      resolve_event: { Args: { _event_id: string }; Returns: undefined }
      resolve_procedure_prices: {
        Args: { _org: string; _preset_ids: string[] }
        Returns: {
          currency: string
          preset_id: string
          source: string
          unit_price: number
        }[]
      }
      resolve_profile_names: {
        Args: Record<PropertyKey, never>
        Returns: {
          display_name: string
          thumbnail_url: string
          user_id: string
        }[]
      }
      restore_blocked_for_replace: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      restore_schema_version: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      restore_table_order: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      restore_transactional: {
        Args: {
          _dry_run?: boolean
          _manifest_schema_version?: string
          _mode?: string
          _payload: Json
        }
        Returns: Json
      }
      retire_entity_circle: {
        Args: { p_entity_id: string; p_reason?: string }
        Returns: boolean
      }
      retire_money_document_set: {
        Args: {
          _credit_note: string
          _invoice: string
          _reason: string
          _receipt: string
        }
        Returns: Json
      }
      retire_organisation: {
        Args: { _mode: string; _org: string; _reason?: string }
        Returns: Json
      }
      retry_event: { Args: { _event_id: string }; Returns: undefined }
      revert_invoice_lock_backfill: {
        Args: { _batch?: string; _invoice_id?: string }
        Returns: Json
      }
      revert_org_role_backfill: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      revoke_booking_token: { Args: { _token: string }; Returns: undefined }
      route_module: { Args: { _key: string }; Returns: string }
      run_dispatch_charge_selftest: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      seed_org_stock: {
        Args: { _master_ids: string[]; _org: string }
        Returns: number
      }
      set_org_currency: {
        Args: { _currency: string; _org: string }
        Returns: undefined
      }
      set_org_module: {
        Args: { _enabled: boolean; _module: string; _org_id: string }
        Returns: {
          created_at: string
          enabled: boolean
          id: string
          module: string
          org_id: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "org_modules"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_org_role: {
        Args: { _org: string; _reason?: string; _role: string; _user: string }
        Returns: Json
      }
      set_patient_portal_pin: {
        Args: { _patient_id: string; _pin: string }
        Returns: undefined
      }
      set_share_token_pin: {
        Args: { _id: string; _pin: string; _target: string }
        Returns: undefined
      }
      set_user_assignment: {
        Args: {
          _allow_zero?: boolean
          _assignment_id?: string
          _entity_id?: string
          _expires?: string
          _is_primary?: boolean
          _reason?: string
          _type: string
          _user: string
          _value?: string
        }
        Returns: Json
      }
      shadow_sync_invoice: { Args: { _invoice_id: string }; Returns: undefined }
      shipment_delivery_selftest: { Args: { _atomic?: boolean }; Returns: Json }
      submit_patient_portal_action: {
        Args: { _action_type: string; _payload: Json; _token: string }
        Returns: Json
      }
      supersede_aligner_treatment: {
        Args: {
          _new_days: number
          _new_plan_id: string
          _new_total: number
          _old_id: string
          _reason: string
        }
        Returns: string
      }
      supersede_device_lot: {
        Args: { p_lot_id: string; p_reason?: string }
        Returns: string
      }
      svc_visible_project_count: { Args: { _user: string }; Returns: number }
      unbilled_procedures_register: {
        Args: { _patient_id?: string }
        Returns: {
          age_days: number
          completed_at: string
          fee: number
          patient_id: string
          patient_name: string
          procedure_code: string
          procedure_id: string
          procedure_name: string
          provider_id: string
        }[]
      }
      unquoted_plan_options_register: {
        Args: { _patient_id?: string }
        Returns: {
          age_days: number
          created_at: string
          option_id: string
          option_name: string
          option_status: string
          patient_id: string
          patient_name: string
          plan_id: string
          plan_name: string
          total_estimate: number
        }[]
      }
      update_org_billing_profile: {
        Args: {
          _billing_address: string
          _invoice_footer: string
          _invoice_prefix: string
          _legal_name: string
          _org: string
          _tax_identifier: string
        }
        Returns: undefined
      }
      update_organisation: {
        Args: {
          _is_default?: boolean
          _kind?: string
          _name?: string
          _org_id: string
          _slug?: string
        }
        Returns: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          billing_address: string | null
          created_at: string
          credit_expiry_months: number
          default_currency: string | null
          id: string
          invoice_footer: string | null
          invoice_prefix: string | null
          is_default: boolean
          is_internal: boolean
          kind: string
          legal_name: string | null
          name: string
          slug: string | null
          tax_identifier: string | null
          thumbnail_url: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "organisations"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      upsert_booking_token: {
        Args: {
          _duration_minutes?: number
          _expires_in_days?: number
          _label?: string
          _lookahead_days?: number
          _pin?: string
          _provider_id: string
          _slot_end_hour?: number
          _slot_start_hour?: number
          _weekdays?: number[]
        }
        Returns: string
      }
      user_access_links: { Args: { _user: string }; Returns: Json }
      user_has_any_role: {
        Args: { _roles: string[]; _user_id: string }
        Returns: boolean
      }
      user_org_ids: { Args: { _user: string }; Returns: string[] }
      user_visible_project_count: { Args: { _user: string }; Returns: number }
      validate_caller_entity_id: {
        Args: { _clinic?: string; _id: string; _kind: string }
        Returns: string
      }
      verify_signed_consent: { Args: { _id: string }; Returns: Json }
      void_credit_lot: {
        Args: { _lot_id: string; _reason?: string }
        Returns: {
          created_at: string
          created_by: string | null
          created_via: string
          currency: string
          expires_at: string | null
          id: string
          is_void: boolean
          issued_at: string
          notes: string | null
          org_id: string | null
          original_amount: number
          party_entity_id: string | null
          patient_id: string | null
          refundable_to_cash: boolean
          remaining_amount: number
          source: string
          source_invoice_id: string | null
          source_receipt_id: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "credit_lots"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      void_unpaid_invoice: {
        Args: { _invoice_id: string; _reason: string }
        Returns: Json
      }
      wake_event_dispatcher: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      zero_access_people: {
        Args: Record<PropertyKey, never>
        Returns: {
          attachments: string[]
          display_name: string
          email: string
          global_role: string
          user_id: string
          visible_projects: number
        }[]
      }
    }
    Enums: {
      signup_request_status:
        | "pending"
        | "info_requested"
        | "approved"
        | "rejected"
        | "cancelled"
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
      signup_request_status: [
        "pending",
        "info_requested",
        "approved",
        "rejected",
        "cancelled",
      ],
    },
  },
} as const
