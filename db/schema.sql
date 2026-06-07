-- ============================================================================
-- QUILOO LEDGER & VAULT - UPDATED MULTI-ROLE DATABASE SCHEMA
-- ============================================================================

-- 1. Transactions Registry (Investment & Debt - Tab 3)
CREATE TABLE IF NOT EXISTS public.transactions (
    id SERIAL PRIMARY KEY,
    date TIMESTAMP NOT NULL,
    amount NUMERIC(15, 2) NOT NULL,
    type VARCHAR(50) NOT NULL CHECK (type IN ('disbursement', 'repayment', 'interest_payment')),
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_transactions_date ON public.transactions(date);

-- 2. Daily Operations Registry (Tab 1)
CREATE TABLE IF NOT EXISTS public.daily_operations (
    id SERIAL PRIMARY KEY,
    date DATE NOT NULL,
    eggs_collected INTEGER NOT NULL,
    feed_consumed_kg NUMERIC(10, 2) NOT NULL,
    eggs_sold INTEGER NOT NULL,
    revenue NUMERIC(15, 2) NOT NULL,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_daily_ops_date ON public.daily_operations(date);

-- 3. Capital Expenditure & Invoices (Tab 2)
CREATE TABLE IF NOT EXISTS public.capex_invoices (
    id SERIAL PRIMARY KEY,
    date DATE NOT NULL,
    item_name VARCHAR(255) NOT NULL,
    amount NUMERIC(15, 2) NOT NULL,
    invoice_number VARCHAR(100),
    category VARCHAR(100) NOT NULL CHECK (category IN ('Equipment', 'Construction', 'Vehicle', 'Other')),
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_capex_date ON public.capex_invoices(date);

-- 4. Administrative Configurations & Credentials Store (Tab 3 Settings)
CREATE TABLE IF NOT EXISTS public.admin_config (
    key VARCHAR(50) PRIMARY KEY,
    value TEXT NOT NULL
);

-- Seed default legacy settings if missing
INSERT INTO public.admin_config (key, value) VALUES
('admin_username', 'admin'),
('admin_password', 'admin123'),
('admin_email', 'rohit04bl@iimklive.com'),
('agreement_start_date', ''),
('agreement_end_date', ''),
('agreement_interest_rate', '14')
ON CONFLICT (key) DO NOTHING;

-- 5. Business Vault Metadata Store
CREATE TABLE IF NOT EXISTS public.documents (
    id SERIAL PRIMARY KEY,
    filename VARCHAR(255) NOT NULL,
    file_path TEXT NOT NULL,
    file_url TEXT NOT NULL,
    category VARCHAR(100) DEFAULT 'Other',
    uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 6. User Profiles Table Linked to auth.users (Multi-Role Auth)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    username TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('Admin', 'Business_User')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- ============================================================================
-- ROW-LEVEL SECURITY (RLS) & POLICIES SETUP
-- ============================================================================

-- Enable RLS on all tables
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.capex_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Helper security definer function to avoid infinite recursion checking roles
CREATE OR REPLACE FUNCTION public.is_admin(user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = user_id AND role = 'Admin'
  );
$$;

-- 6.1 Policies for public.profiles
CREATE POLICY "Allow auth users to view all profiles" ON public.profiles
    TO authenticated USING (true);

CREATE POLICY "Allow users to update own profile" ON public.profiles
    TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

CREATE POLICY "Admins can manage all profiles" ON public.profiles
    TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- 6.2 Policies for public.transactions (Investment & Debt - Read-Only for Business_User)
CREATE POLICY "Allow auth users to view transactions" ON public.transactions
    TO authenticated USING (true);

CREATE POLICY "Admins can manage transactions" ON public.transactions
    TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- 6.3 Policies for public.daily_operations (Both roles can read & write, Admins delete)
CREATE POLICY "Allow auth users to view daily_operations" ON public.daily_operations
    TO authenticated USING (true);

CREATE POLICY "Allow auth users to insert daily_operations" ON public.daily_operations
    TO authenticated WITH CHECK (true);

CREATE POLICY "Allow auth users to update daily_operations" ON public.daily_operations
    TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Admins can delete daily_operations" ON public.daily_operations
    TO authenticated USING (public.is_admin(auth.uid()));

-- 6.4 Policies for public.capex_invoices (Both roles can read & write, Admins delete)
CREATE POLICY "Allow auth users to view capex_invoices" ON public.capex_invoices
    TO authenticated USING (true);

CREATE POLICY "Allow auth users to insert capex_invoices" ON public.capex_invoices
    TO authenticated WITH CHECK (true);

CREATE POLICY "Allow auth users to update capex_invoices" ON public.capex_invoices
    TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Admins can delete capex_invoices" ON public.capex_invoices
    TO authenticated USING (public.is_admin(auth.uid()));

-- 6.5 Policies for public.admin_config (Admin only modifications, Read-Only for Business_User)
CREATE POLICY "Allow auth users to view admin_config" ON public.admin_config
    TO authenticated USING (true);

CREATE POLICY "Admins can manage admin_config" ON public.admin_config
    TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- 6.6 Policies for public.documents (Admin only modifications, Read-Only for Business_User)
CREATE POLICY "Allow auth users to view documents" ON public.documents
    TO authenticated USING (true);

CREATE POLICY "Admins can manage documents" ON public.documents
    TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- ============================================================================
-- AUTH USER PROFILE CREATION TRIGGER
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, username, role)
  VALUES (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'role', 'Business_User')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN new;
END;
$$;

-- Trigger execution
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- ============================================================================
-- SECURE ADMIN RPC USER MANAGEMENT FUNCTIONS (service_role equivalents)
-- ============================================================================

-- A. Create New User RPC
CREATE OR REPLACE FUNCTION public.create_new_user(
    email TEXT,
    password TEXT,
    role TEXT,
    username TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    new_user_id UUID;
    encrypted_pw TEXT;
BEGIN
    -- Check if calling user is an Admin
    IF NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION 'Access Denied: Only administrators can create users.';
    END IF;

    -- Hash the password using extensions.crypt (standard pgcrypto in Supabase)
    encrypted_pw := extensions.crypt(password, extensions.gen_salt('bf'));

    -- Insert into auth.users (minimum required fields for email/password provider)
    INSERT INTO auth.users (
        instance_id,
        id,
        aud,
        role,
        email,
        encrypted_password,
        email_confirmed_at,
        raw_app_meta_data,
        raw_user_meta_data,
        created_at,
        updated_at,
        confirmation_token,
        email_change,
        email_change_token_new,
        recovery_token
    )
    VALUES (
        '00000000-0000-0000-0000-000000000000',
        gen_random_uuid(),
        'authenticated',
        'authenticated',
        email,
        encrypted_pw,
        now(),
        jsonb_build_object('provider', 'email', 'providers', array['email']),
        jsonb_build_object('username', username, 'role', role),
        now(),
        now(),
        '',
        '',
        '',
        ''
    )
    RETURNING id INTO new_user_id;

    -- Explicitly create/update public.profiles (failsafe override)
    INSERT INTO public.profiles (id, username, role, created_at, updated_at)
    VALUES (new_user_id, username, role, now(), now())
    ON CONFLICT (id) DO UPDATE
    SET username = EXCLUDED.username,
        role = EXCLUDED.role,
        updated_at = now();

    RETURN new_user_id;
END;
$$;

-- B. Reset User Password RPC
CREATE OR REPLACE FUNCTION public.reset_user_password(
    target_user_id UUID,
    new_password TEXT
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    encrypted_pw TEXT;
BEGIN
    -- Check if calling user is an Admin
    IF NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION 'Access Denied: Only administrators can reset passwords.';
    END IF;

    -- Hash new password
    encrypted_pw := extensions.crypt(new_password, extensions.gen_salt('bf'));

    -- Update password in auth.users
    UPDATE auth.users
    SET encrypted_password = encrypted_pw,
        updated_at = now()
    WHERE id = target_user_id;

    RETURN TRUE;
END;
$$;

-- C. Delete User RPC
CREATE OR REPLACE FUNCTION public.delete_user_admin(
    target_user_id UUID
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
    -- Check if calling user is an Admin
    IF NOT public.is_admin(auth.uid()) THEN
        RAISE EXCEPTION 'Access Denied: Only administrators can delete users.';
    END IF;

    -- Delete user from auth.users (triggers cascading delete to public.profiles)
    DELETE FROM auth.users
    WHERE id = target_user_id;

    RETURN TRUE;
END;
$$;

-- ============================================================================
-- REVENUE & CUSTOMER MANAGEMENT DATABASE (Tab 1)
-- ============================================================================

-- 7. Shops table
CREATE TABLE IF NOT EXISTS public.shops (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    type VARCHAR(50) NOT NULL CHECK (type IN ('Regular', 'Temporary')),
    custom_egg_rate NUMERIC(10, 2) NOT NULL CHECK (custom_egg_rate >= 0),
    phone VARCHAR(50),
    status VARCHAR(50) DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shops_user ON public.shops(user_id);

-- 8. Daily Egg Sales table
CREATE TABLE IF NOT EXISTS public.daily_egg_sales (
    id SERIAL PRIMARY KEY,
    date DATE NOT NULL,
    shop_id INTEGER REFERENCES public.shops(id) ON DELETE CASCADE,
    eggs_sold INTEGER NOT NULL CHECK (eggs_sold >= 0),
    rate_applied NUMERIC(10, 2) NOT NULL CHECK (rate_applied >= 0),
    total_revenue NUMERIC(15, 2) NOT NULL CHECK (total_revenue >= 0),
    wholesale_buyout BOOLEAN DEFAULT FALSE,
    wholesale_cost NUMERIC(15, 2) DEFAULT 0 CHECK (wholesale_cost >= 0),
    notes TEXT,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_egg_sales_date ON public.daily_egg_sales(date);
CREATE INDEX IF NOT EXISTS idx_egg_sales_user ON public.daily_egg_sales(user_id);
CREATE INDEX IF NOT EXISTS idx_egg_sales_shop ON public.daily_egg_sales(shop_id);

-- 9. Daily Operational Expenditure (daily_opex) table
CREATE TABLE IF NOT EXISTS public.daily_opex (
    id SERIAL PRIMARY KEY,
    date DATE NOT NULL,
    category VARCHAR(100) NOT NULL CHECK (category IN ('Land Lease', 'House Rent Storage', 'Feed', 'Travel', 'Miscellaneous')),
    amount NUMERIC(15, 2) NOT NULL CHECK (amount >= 0),
    description TEXT,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_daily_opex_date ON public.daily_opex(date);
CREATE INDEX IF NOT EXISTS idx_daily_opex_user ON public.daily_opex(user_id);

-- Enable RLS on new tables
ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_egg_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_opex ENABLE ROW LEVEL SECURITY;

-- RLS Policies for shops
CREATE POLICY "Allow auth users to view all shops" ON public.shops
    TO authenticated USING (true);

CREATE POLICY "Allow users and admins to manage shops" ON public.shops
    TO authenticated 
    USING (auth.uid() = user_id OR public.is_admin(auth.uid())) 
    WITH CHECK (auth.uid() = user_id OR public.is_admin(auth.uid()));

-- RLS Policies for daily_egg_sales
CREATE POLICY "Allow auth users to view all daily_egg_sales" ON public.daily_egg_sales
    TO authenticated USING (true);

CREATE POLICY "Allow users and admins to manage daily_egg_sales" ON public.daily_egg_sales
    TO authenticated 
    USING (auth.uid() = user_id OR public.is_admin(auth.uid())) 
    WITH CHECK (auth.uid() = user_id OR public.is_admin(auth.uid()));

-- RLS Policies for daily_opex
CREATE POLICY "Allow auth users to view all daily_opex" ON public.daily_opex
    TO authenticated USING (true);

CREATE POLICY "Allow users and admins to manage daily_opex" ON public.daily_opex
    TO authenticated 
    USING (auth.uid() = user_id OR public.is_admin(auth.uid())) 
    WITH CHECK (auth.uid() = user_id OR public.is_admin(auth.uid()));

-- ============================================================================
-- CAPITAL EXPENDITURE & INVOICES DATABASE (Tab 2 Maker-Checker Workflow)
-- ============================================================================

-- 10. capex_ledger table
CREATE TABLE IF NOT EXISTS public.capex_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    date DATE NOT NULL,
    category VARCHAR(100) NOT NULL CHECK (category IN ('Farm Setup', 'Equipment', 'Storage Office Upkeep', 'Travel', 'Miscellaneous')),
    amount NUMERIC(15, 2) NOT NULL CHECK (amount >= 0),
    file_url TEXT,
    bill_not_present BOOLEAN DEFAULT FALSE,
    maker_comments TEXT,
    workflow_status VARCHAR(50) DEFAULT 'Data Entry - Done' CHECK (workflow_status IN ('Data Entry - Done', 'Approved', 'Rejected')),
    created_by UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    uploaded_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    verified_at TIMESTAMP WITH TIME ZONE
);
CREATE INDEX IF NOT EXISTS idx_capex_ledger_date ON public.capex_ledger(date);
CREATE INDEX IF NOT EXISTS idx_capex_ledger_created_by ON public.capex_ledger(created_by);
CREATE INDEX IF NOT EXISTS idx_capex_ledger_status ON public.capex_ledger(workflow_status);

-- Enable RLS on public.capex_ledger
ALTER TABLE public.capex_ledger ENABLE ROW LEVEL SECURITY;

-- RLS Policies for capex_ledger
CREATE POLICY "Allow authenticated users to view capex_ledger" ON public.capex_ledger
    FOR SELECT TO authenticated USING (true);

CREATE POLICY "Allow users to insert own capex_ledger" ON public.capex_ledger
    FOR INSERT TO authenticated WITH CHECK (auth.uid() = created_by);

CREATE POLICY "Allow owners and admins to update capex_ledger" ON public.capex_ledger
    FOR UPDATE TO authenticated 
    USING (
        public.is_admin(auth.uid()) OR 
        (auth.uid() = created_by AND workflow_status = 'Data Entry - Done')
    )
    WITH CHECK (
        public.is_admin(auth.uid()) OR 
        (auth.uid() = created_by AND workflow_status = 'Data Entry - Done')
    );

CREATE POLICY "Allow admins to delete capex_ledger" ON public.capex_ledger
    FOR DELETE TO authenticated USING (public.is_admin(auth.uid()));

