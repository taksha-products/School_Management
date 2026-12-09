import { model, Schema, type Document, type Types } from "mongoose";

export type BusStatus = "active" | "inactive";

/** A boarding point on the bus route, priced from the route source. */
export interface IBusStop {
  name: string;
  /** Display / travel order along the route (0-based or 1-based; UI uses 1..n). */
  order: number;
  /** Monthly transport fee from route source to this stop (INR). */
  fareFromSource: number;
}

export interface IBus extends Document {
  organizationId: Types.ObjectId;
  busNumber: string;
  routeName: string;
  /** Short route number shown on the live map (e.g. "R5"). Optional. */
  routeNumber?: string;
  /** Route start (e.g. neighborhood / first pickup area). */
  routeSource?: string;
  /** Route end (typically the school). */
  routeDestination?: string;
  /** Ordered stops with fare from source to that stop. */
  stops: IBusStop[];
  driverName: string;
  driverPhone: string;
  capacity: number;
  status: BusStatus;
}

const busStopSchema = new Schema<IBusStop>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    order: { type: Number, required: true, min: 0 },
    fareFromSource: { type: Number, required: true, min: 0 }
  },
  { _id: false }
);

const busSchema = new Schema<IBus>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    busNumber: { type: String, required: true },
    routeName: { type: String, required: true },
    routeNumber: { type: String, trim: true, maxlength: 20 },
    routeSource: { type: String, trim: true, maxlength: 100 },
    routeDestination: { type: String, trim: true, maxlength: 100 },
    stops: { type: [busStopSchema], default: [] },
    driverName: { type: String, required: true },
    driverPhone: { type: String, required: true },
    capacity: { type: Number, required: true },
    status: { type: String, enum: ["active", "inactive"], default: "active" }
  },
  { timestamps: true }
);

busSchema.index({ organizationId: 1 });
busSchema.index({ organizationId: 1, status: 1 });
busSchema.index({ organizationId: 1, busNumber: 1 }, { unique: true });

export const Bus = model<IBus>("Bus", busSchema);
