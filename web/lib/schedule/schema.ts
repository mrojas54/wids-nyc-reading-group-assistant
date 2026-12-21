import type { Database } from "@/lib/database.types";
import type { EmailStatus } from "./invites";

// Scoped additive overlay for migrations 041-042, until types are regenerated
// against an applied schema. Keep the generated baseline file untouched.
type Meeting = Database["public"]["Tables"]["meetings"];
export type PortalInviteStatus = "pending" | "accepted" | "needs_action";
export type DeliveryRow = {
  meeting_id: number; recipient_email: string; status: EmailStatus;
  gmail_message_id: string | null; updated_at: string;
};
export type SchedulingDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & {
    Tables: Omit<Database["public"]["Tables"], "meetings"> & {
      meetings: {
        Row: Meeting["Row"] & { portal_invite_status: PortalInviteStatus | null; test_recipient_id: number | null };
        Insert: Meeting["Insert"] & { portal_invite_status?: PortalInviteStatus | null; test_recipient_id?: number | null };
        Update: Meeting["Update"] & { portal_invite_status?: PortalInviteStatus | null; test_recipient_id?: number | null };
        Relationships: Meeting["Relationships"];
      };
      meeting_invitation_deliveries: {
        Row: DeliveryRow;
        Insert: Pick<DeliveryRow, "meeting_id" | "recipient_email"> & Partial<Omit<DeliveryRow, "meeting_id" | "recipient_email">>;
        Update: Partial<DeliveryRow>;
        Relationships: [{ foreignKeyName: "meeting_invitation_deliveries_meeting_id_fkey"; columns: ["meeting_id"]; isOneToOne: false; referencedRelation: "meetings"; referencedColumns: ["id"] }];
      };
    };
  };
};
