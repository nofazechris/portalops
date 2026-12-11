#![cfg_attr(not(feature = "std"), no_std, no_main)]

/// PortalOps Registry: a public, on-chain notebook of "which metadata describes this contract".
///
/// A publisher records, for a contract address, the hash of the metadata file that describes the contract's events, plus a short label.
/// Anyone can then check a metadata file they were given against that hash, and PortalOps (which watches this contract's own events)
/// can show who vouched for what. Entries are kept per publisher, so nobody can overwrite or censor anyone else's claim.
///
/// What it does NOT do: it does not prove that the publisher owns or deployed the contract. It records a claim by an account, and the
/// reader decides which accounts to trust. It never holds or moves funds.
#[ink::contract]
mod portalops_registry {
    use ink::prelude::string::String;
    use ink::storage::Mapping;

    /// Longest label, in bytes.
    pub const MAX_LABEL: usize = 64;

    #[ink(event)]
    pub struct Published {
        /// The account that made the claim.
        #[ink(topic)]
        publisher: AccountId,
        /// The contract the claim is about.
        #[ink(topic)]
        contract: AccountId,
        /// Hash of the metadata file that describes the contract's events.
        metadata_hash: [u8; 32],
        label: String,
    }

    #[ink(event)]
    pub struct Revoked {
        #[ink(topic)]
        publisher: AccountId,
        #[ink(topic)]
        contract: AccountId,
    }

    #[derive(Debug, PartialEq, Eq)]
    #[ink::scale_derive(Encode, Decode, TypeInfo)]
    pub enum Error {
        /// The hash is all zeros, which is never a real hash.
        EmptyHash,
        /// The label is longer than 64 bytes.
        LabelTooLong,
        /// The caller has no entry for this contract.
        NotFound,
    }

    pub type Result<T> = core::result::Result<T, Error>;

    #[ink(storage)]
    pub struct PortalOpsRegistry {
        /// (publisher, contract) -> metadata hash.
        entries: Mapping<(AccountId, AccountId), [u8; 32]>,
        /// How many claims have ever been published (counts updates too).
        published: u64,
    }

    impl PortalOpsRegistry {
        #[ink(constructor)]
        pub fn new() -> Self {
            Self { entries: Mapping::default(), published: 0 }
        }

        /// Records (or replaces) the caller's claim about `contract`.
        #[ink(message)]
        pub fn publish(&mut self, contract: AccountId, metadata_hash: [u8; 32], label: String) -> Result<()> {
            if metadata_hash == [0u8; 32] {
                return Err(Error::EmptyHash);
            }
            if label.len() > MAX_LABEL {
                return Err(Error::LabelTooLong);
            }
            let publisher = self.env().caller();
            self.entries.insert((publisher, contract), &metadata_hash);
            self.published = self.published.saturating_add(1);
            self.env().emit_event(Published { publisher, contract, metadata_hash, label });
            Ok(())
        }

        /// Removes the caller's own claim about `contract`.
        #[ink(message)]
        pub fn revoke(&mut self, contract: AccountId) -> Result<()> {
            let publisher = self.env().caller();
            if self.entries.take((publisher, contract)).is_none() {
                return Err(Error::NotFound);
            }
            self.env().emit_event(Revoked { publisher, contract });
            Ok(())
        }

        /// The metadata hash `publisher` recorded for `contract`, if any.
        #[ink(message)]
        pub fn get(&self, publisher: AccountId, contract: AccountId) -> Option<[u8; 32]> {
            self.entries.get((publisher, contract))
        }

        /// How many claims have been published in total.
        #[ink(message)]
        pub fn total_published(&self) -> u64 {
            self.published
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn accounts() -> ink::env::test::DefaultAccounts<ink::env::DefaultEnvironment> {
            ink::env::test::default_accounts::<ink::env::DefaultEnvironment>()
        }

        #[ink::test]
        fn publish_then_read_back() {
            let a = accounts();
            let mut r = PortalOpsRegistry::new();
            assert_eq!(r.get(a.alice, a.bob), None);
            assert_eq!(r.publish(a.bob, [7u8; 32], "ping".into()), Ok(()));
            assert_eq!(r.get(a.alice, a.bob), Some([7u8; 32]));
            assert_eq!(r.total_published(), 1);
            assert_eq!(ink::env::test::recorded_events().count(), 1);
        }

        #[ink::test]
        fn claims_are_per_publisher() {
            let a = accounts();
            let mut r = PortalOpsRegistry::new();
            r.publish(a.charlie, [1u8; 32], "mine".into()).unwrap();
            ink::env::test::set_caller::<ink::env::DefaultEnvironment>(a.bob);
            r.publish(a.charlie, [2u8; 32], "theirs".into()).unwrap();
            assert_eq!(r.get(a.alice, a.charlie), Some([1u8; 32]), "bob's claim did not touch alice's");
            assert_eq!(r.get(a.bob, a.charlie), Some([2u8; 32]));
            // Bob cannot remove Alice's claim: he only has his own.
            assert_eq!(r.revoke(a.charlie), Ok(()));
            assert_eq!(r.get(a.alice, a.charlie), Some([1u8; 32]));
            assert_eq!(r.get(a.bob, a.charlie), None);
        }

        #[ink::test]
        fn rejects_bad_input() {
            let a = accounts();
            let mut r = PortalOpsRegistry::new();
            assert_eq!(r.publish(a.bob, [0u8; 32], "x".into()), Err(Error::EmptyHash));
            let long = "x".repeat(MAX_LABEL + 1);
            assert_eq!(r.publish(a.bob, [1u8; 32], long), Err(Error::LabelTooLong));
            assert_eq!(r.publish(a.bob, [1u8; 32], "x".repeat(MAX_LABEL)), Ok(()));
            assert_eq!(r.total_published(), 1, "refused calls change nothing");
        }

        #[ink::test]
        fn revoke_needs_an_entry() {
            let a = accounts();
            let mut r = PortalOpsRegistry::new();
            assert_eq!(r.revoke(a.bob), Err(Error::NotFound));
            r.publish(a.bob, [3u8; 32], "x".into()).unwrap();
            assert_eq!(r.revoke(a.bob), Ok(()));
            assert_eq!(r.get(a.alice, a.bob), None);
            assert_eq!(r.revoke(a.bob), Err(Error::NotFound));
        }
    }
}
